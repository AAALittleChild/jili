/**
 * PDF 抽取测试：假解析器覆盖边界，真 pdf.js 覆盖端到端。
 *
 * 真解析那一条用的是现场生成的最小 PDF（带 xref），
 * 所以"能不能真的读出一行字"是被验证过的，不是猜的。
 */
import assert from "node:assert/strict";
import { extractPdfText } from "../src/core/pdfText.js";

let pass = 0;
const failures = [];
async function test(name, fn) {
  try {
    await fn();
    pass += 1;
    console.log(`✔ ${name}`);
  } catch (error) {
    failures.push({ name, message: error.message });
    console.log(`✘ ${name}\n    ${String(error.message).split("\n")[0]}`);
  }
}

/** 生成一个最小 PDF（含一行 ASCII 文本） */
function buildPdf(lines) {
  const objects = [];
  objects.push("<< /Type /Catalog /Pages 2 0 R >>");
  objects.push(`<< /Type /Pages /Kids [${lines.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] /Count ${lines.length} >>`);

  lines.forEach((text, index) => {
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents ${4 + index * 3} 0 R /Resources << /Font << /F1 ${5 + index * 3} 0 R >> >> >>`,
    );
    const stream = `BT /F1 16 Tf 20 100 Td (${text}) Tj ET`;
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  });

  let pdf = "%PDF-1.4\n";
  const offsets = [];
  objects.forEach((body, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });

  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(pdf, "latin1"));
}

/** 假解析器：不依赖 pdf.js，专门测边界 */
function fakeGetDocument(pages) {
  return () => ({
    promise: Promise.resolve({
      numPages: pages.length,
      getPage: async (index) => ({
        getTextContent: async () => ({ items: pages[index - 1].map((str) => ({ str })) }),
        cleanup() {},
      }),
      destroy: async () => {},
    }),
  });
}

await test("没有解析器时如实返回 unsupported", async () => {
  const result = await extractPdfText(new Uint8Array([1, 2, 3]), {});
  assert.equal(result.kind, "unsupported");
  assert.ok(result.reason.includes("缺少"));
});

await test("多页文本被拼起来", async () => {
  const result = await extractPdfText(new Uint8Array([1]), {
    getDocument: fakeGetDocument([["第一页"], ["第二页"]]),
  });
  assert.equal(result.kind, "pdf");
  assert.ok(result.text.includes("第一页"));
  assert.ok(result.text.includes("第二页"));
  assert.equal(result.pages, 2);
});

await test("页数上限生效，不会把整本书读完", async () => {
  const many = Array.from({ length: 10 }, (_, i) => [`page${i}`]);
  const result = await extractPdfText(new Uint8Array([1]), { getDocument: fakeGetDocument(many), maxPages: 3 });
  assert.equal(result.pages, 3);
  assert.ok(result.text.includes("page2"));
  assert.ok(!result.text.includes("page3"), "超出上限的页不该被读");
});

await test("字符上限生效并标记截断", async () => {
  const long = [["字".repeat(500)]];
  const result = await extractPdfText(new Uint8Array([1]), { getDocument: fakeGetDocument(long), maxChars: 100 });
  assert.equal(result.text.length, 100);
  assert.equal(result.truncated, true);
});

await test("PDF 里没有文字时返回 empty（扫描件）", async () => {
  const result = await extractPdfText(new Uint8Array([1]), { getDocument: fakeGetDocument([[], []]) });
  assert.equal(result.kind, "empty");
  assert.ok(result.reason.includes("扫描件"));
});

await test("解析器抛错时不抛出去，返回 unsupported", async () => {
  const result = await extractPdfText(new Uint8Array([1]), {
    getDocument: () => {
      throw new Error("broken pdf");
    },
  });
  assert.equal(result.kind, "unsupported");
  assert.ok(result.reason.includes("broken pdf"));
});

await test("真 pdf.js：能从现场生成的 PDF 里读出一行字", async () => {
  const mod = await import("../vendor/pdfjs/pdf.js");
  mod.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdfjs/pdf.worker.js", import.meta.url).href;
  const { getDocument } = mod;
  const bytes = buildPdf(["Hello PDF 2026 report"]);

  const result = await extractPdfText(bytes, { getDocument });
  assert.equal(result.kind, "pdf", `应解析成功，实际 ${result.reason ?? result.kind}`);
  assert.ok(result.text.includes("Hello PDF 2026 report"), `实际文本「${result.text}」`);
});

await test("真 pdf.js：多页 PDF 能读到第二页", async () => {
  const mod = await import("../vendor/pdfjs/pdf.js");
  mod.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdfjs/pdf.worker.js", import.meta.url).href;
  const { getDocument } = mod;
  const bytes = buildPdf(["First page text", "Second page text"]);

  const result = await extractPdfText(bytes, { getDocument });
  assert.equal(result.kind, "pdf");
  assert.ok(result.text.includes("First page text"));
  assert.ok(result.text.includes("Second page text"));
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
