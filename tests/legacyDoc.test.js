/**
 * 旧版 .doc / .xls 粗提取测试。
 *
 * 期望很低但必须诚实：能捞到就捞，捞不到就说捞不到，绝不返回乱码当正文。
 */
import assert from "node:assert/strict";
import { extractLegacyDocText } from "../src/core/legacyDoc.js";

let pass = 0;
const failures = [];
function test(name, fn) {
  try {
    fn();
    pass += 1;
    console.log(`✔ ${name}`);
  } catch (error) {
    failures.push({ name, message: error.message });
    console.log(`✘ ${name}\n    ${String(error.message).split("\n")[0]}`);
  }
}

/** 按 UTF-16LE 编码，并在前后加二进制噪音 */
function utf16Doc(text) {
  const body = Buffer.from(text, "utf16le");
  const noise = Buffer.from([0x00, 0xff, 0x10, 0x92, 0xd0, 0xcf, 0x11, 0xe0]);
  return new Uint8Array(Buffer.concat([noise, body, noise]));
}

/** 手工 GBK 编码（测试里不引第三方库） */
const GBK = {
  房: [0xb7, 0xbf],
  屋: [0xce, 0xdd],
  租: [0xd7, 0xe2],
  赁: [0xc1, 0xde],
  合: [0xba, 0xcf],
  同: [0xcd, 0xac],
};
function gbkDoc(text) {
  const bytes = [0x00, 0x01, 0x02];
  for (const char of text) {
    const pair = GBK[char];
    if (pair) bytes.push(...pair);
  }
  bytes.push(0x00, 0x01);
  return new Uint8Array(bytes);
}

test("UTF-16LE：能捞出中文句子", () => {
  const result = extractLegacyDocText(utf16Doc("房屋租赁合同 甲方 乙方"));
  assert.equal(result.kind, "doc");
  assert.ok(result.text.includes("房屋租赁合同"), `实际「${result.text}」`);
});

test("UTF-16LE：英文也能捞（老 .doc 里的英文段落）", () => {
  const result = extractLegacyDocText(utf16Doc("Lease agreement between party A"));
  assert.equal(result.kind, "doc");
  assert.ok(result.text.includes("Lease agreement"));
});

test("GBK：老文档的编码也能兜住", () => {
  const result = extractLegacyDocText(gbkDoc("房屋租赁合同"));
  assert.equal(result.kind, "doc", `应识别为 doc，实际 ${result.kind}`);
  assert.ok(result.text.includes("房屋"), `实际「${result.text}」`);
});

test("纯二进制噪音：老实说没捞到，不返回乱码", () => {
  const noise = new Uint8Array(2000);
  for (let i = 0; i < noise.length; i += 1) noise[i] = (i * 37) & 0xff;
  const result = extractLegacyDocText(noise);
  // 噪音里可能碰巧出现片段，但不应产出可读中文
  const hasCjk = /[\u4e00-\u9fff]{2,}/.test(result.text);
  assert.equal(hasCjk, false, `不该产出中文乱码，实际「${result.text.slice(0, 60)}」`);
});

test("空文件返回 empty", () => {
  const result = extractLegacyDocText(new Uint8Array([]));
  assert.equal(result.kind, "empty");
});

test("超长内容会截断", () => {
  const long = "房屋租赁合同".repeat(3000);
  const result = extractLegacyDocText(utf16Doc(long), { maxChars: 500 });
  assert.ok(result.text.length <= 500, `实际长度 ${result.text.length}`);
});
