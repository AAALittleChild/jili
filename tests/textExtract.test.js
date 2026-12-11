/**
 * 正文抽取测试：纯文本、OOXML（自己造 zip）、不支持的类型、截断。
 *
 * 用一个手工构造的 zip 来测 docx/pptx，这样不依赖任何第三方库，
 * 也顺便验证了「zip 解析 + deflate 解压 + XML 去标签」这条链路真的通。
 */
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { extractTextFromBytes, stripMarkup, readZipEntries } from "../src/core/textExtract.js";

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

const inflateRaw = (bytes) => new Uint8Array(zlib.inflateRawSync(Buffer.from(bytes)));

/** 造一个最小 zip：支持 stored(0) 与 deflate(8) */
function buildZip(files) {
  const chunks = [];
  const central = [];
  let offset = 0;

  for (const file of files) {
    const method = file.method ?? 0;
    const nameBuf = Buffer.from(file.name, "utf8");
    const raw = Buffer.from(file.data, "utf8");
    const compressed = method === 8 ? zlib.deflateRawSync(raw) : raw;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);

    chunks.push(local, nameBuf, compressed);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt32LE(compressed.length, 20);
    cd.writeUInt32LE(raw.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([cd, nameBuf]));

    offset += local.length + nameBuf.length + compressed.length;
  }

  const centralBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return new Uint8Array(Buffer.concat([...chunks, centralBuf, eocd]));
}

await test("stripMarkup: 去标签、解实体、压空白", () => {
  assert.equal(stripMarkup("<w:p><w:t>上海</w:t>&amp;<w:t>酒店</w:t></w:p>"), "上海 & 酒店");
});

await test("纯文本：直接 UTF-8 解码", async () => {
  const bytes = new Uint8Array(Buffer.from("发票里的金额是 1288 元", "utf8"));
  const result = await extractTextFromBytes(bytes, "note.txt");
  assert.equal(result.kind, "text");
  assert.ok(result.text.includes("1288"));
});

await test("docx（stored）：能从 zip 里取出正文", async () => {
  const zip = buildZip([
    { name: "word/document.xml", data: "<w:body><w:t>上海酒店发票</w:t></w:body>", method: 0 },
  ]);
  const result = await extractTextFromBytes(zip, "发票.docx", { inflateRaw });
  assert.equal(result.kind, "ooxml");
  assert.ok(result.text.includes("上海酒店发票"), `实际「${result.text}」`);
});

await test("docx（deflate）：解压后同样能取到正文", async () => {
  const zip = buildZip([{ name: "word/document.xml", data: "<w:t>北京出差报销单</w:t>", method: 8 }]);
  const result = await extractTextFromBytes(zip, "报销.docx", { inflateRaw });
  assert.ok(result.text.includes("北京出差报销单"), `实际「${result.text}」`);
});

await test("pptx：取 slides 里的文字", async () => {
  const zip = buildZip([
    { name: "ppt/slides/slide1.xml", data: "<a:t>第 3 章 算法</a:t>", method: 8 },
    { name: "ppt/slides/slide2.xml", data: "<a:t>递归与分治</a:t>", method: 8 },
  ]);
  const result = await extractTextFromBytes(zip, "课件.pptx", { inflateRaw });
  assert.ok(result.text.includes("第 3 章 算法"), `实际「${result.text}」`);
  assert.ok(result.text.includes("递归与分治"));
});

await test("PDF：明确报不支持，而不是返回乱码", async () => {
  const result = await extractTextFromBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46]), "合同.pdf");
  assert.equal(result.kind, "unsupported");
  assert.ok(result.reason.includes("PDF"), `原因要说明白，实际 ${result.reason}`);
});

await test("未知类型：报不支持并带上扩展名", async () => {
  const result = await extractTextFromBytes(new Uint8Array([1, 2, 3]), "程序.exe");
  assert.equal(result.kind, "unsupported");
  assert.ok(result.reason.includes("exe"));
});

await test("空文件：返回 empty 而不是抛错", async () => {
  const result = await extractTextFromBytes(new Uint8Array([]), "a.txt");
  assert.equal(result.kind, "empty");
});

await test("超长正文会被截断，并标记 truncated", async () => {
  const bytes = new Uint8Array(Buffer.from("字".repeat(500), "utf8"));
  const result = await extractTextFromBytes(bytes, "长.txt", { maxChars: 100 });
  assert.equal(result.truncated, true);
  assert.equal(result.text.length, 100);
});

await test("zip 解析：坏数据不抛错，返回空表", async () => {
  const entries = await readZipEntries(new Uint8Array([1, 2, 3, 4]), inflateRaw);
  assert.equal(entries.size, 0);
});

await test("旧版 .doc：走粗提取，能捞到中文", async () => {
  const bytes = new Uint8Array(Buffer.from("房屋租赁合同", "utf16le"));
  const result = await extractTextFromBytes(bytes, "老合同.doc");
  assert.equal(result.kind, "doc", `实际 ${result.kind}`);
  assert.ok(result.text.includes("房屋租赁合同"), `实际「${result.text}」`);
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
