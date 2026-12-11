/**
 * PDF 正文的端到端测试：选 PDF → 抽正文 → 用正文里的词能搜到。
 *
 * 用真的 pdf.js 解析一份现场生成的 PDF，不是假数据。
 */
import assert from "node:assert/strict";

function buildPdf(text) {
  const objects = [];
  objects.push("<< /Type /Catalog /Pages 2 0 R >>");
  objects.push("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  objects.push(
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
  );
  const stream = `BT /F1 16 Tf 20 100 Td (${text}) Tj ET`;
  objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");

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

class FakeElement {
  constructor(id) {
    this.id = id;
    this.innerHTML = "";
    this.textContent = "";
    this.value = "";
    this.hidden = false;
    this.files = null;
    this.handlers = {};
  }
  addEventListener(type, fn) {
    (this.handlers[type] ??= []).push(fn);
  }
  insertAdjacentHTML(_position, html) {
    this.innerHTML += html;
  }
  getAttribute() {
    return null;
  }
  setAttribute() {}
  classList = { toggle: () => false, contains: () => false };
  click() {}
}

const elements = new Map();
const getById = (id) => {
  if (!elements.has(id)) elements.set(id, new FakeElement(id));
  return elements.get(id);
};

globalThis.document = {
  getElementById: getById,
  addEventListener() {},
  createElement: () => new FakeElement("created"),
};
globalThis.window = {};

await import("../src/ui/main.js");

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

const tick = (ms = 120) => new Promise((resolve) => setTimeout(resolve, ms));

function pdfFile(relativePath, text) {
  const bytes = buildPdf(text);
  return {
    name: relativePath.split("/").pop(),
    size: bytes.byteLength,
    lastModified: Date.now(),
    type: "application/pdf",
    webkitRelativePath: relativePath,
    arrayBuffer: async () => bytes.buffer.slice(0),
  };
}

await test("PDF 的正文能被抽出来，并且搜得到", async () => {
  const input = getById("dir-input");
  input.files = [pdfFile("报告/年度总结.pdf", "Annual revenue review 2026")];
  input.handlers.change[0]({ target: input });
  await tick(200);

  getById("btn-content").handlers.click[0]();
  // pdf.js 首次加载 + 解析，给足时间
  await tick(2500);

  const note = getById("note").textContent;
  assert.ok(note.includes("已抽取 1"), `应抽到 1 个文件，实际 ${note}`);

  getById("q").value = "revenue";
  getById("btn-search").handlers.click[0]();
  await tick(120);

  const list = getById("list").innerHTML;
  assert.ok(list.includes("年度总结.pdf"), `应能搜到正文里的词，实际 ${list.slice(0, 200)}`);
  assert.ok(list.includes("正文"), "理由里应标明正文命中");
});

await test("PDF 里没有文字时如实说「可能是扫描件」", async () => {
  const input = getById("dir-input");
  // 空内容流的 PDF：能打开但没有文字层
  const empty = {
    name: "扫描件.pdf",
    size: 10,
    lastModified: Date.now(),
    type: "application/pdf",
    webkitRelativePath: "报告/扫描件.pdf",
    arrayBuffer: async () => buildPdf("").buffer.slice(0),
  };
  input.files = [empty];
  input.handlers.change[0]({ target: input });
  await tick(200);

  getById("btn-content").handlers.click[0]();
  await tick(2500);

  const note = getById("note").textContent;
  assert.ok(note.includes("不支持") || note.includes("扫描件"), `应如实报告，实际 ${note}`);
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
