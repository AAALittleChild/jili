/**
 * 词表索引：记录形状 + 失效判据 + 读回映射。
 *
 * 最要紧的一条：记录里**不许出现原文**。隐私承诺不是文档里的一句话，
 * 要由这个测试按住——否则某天有人图方便塞个 content 字段，承诺就破了。
 */
import assert from "node:assert/strict";
import {
  INDEX_VERSION,
  MAX_STORED_TOKENS,
  toIndexRecord,
  isRecordStale,
  recordsToTokenMap,
} from "../src/core/indexStore.js";

const file = { id: "/sdcard/DCIM/IMG_1.jpg", name: "IMG_1.jpg", sizeKB: 2400, modifiedAt: "2026-03-12 14:22" };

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

test("记录里只有词与元数据，没有原文", () => {
  const record = toIndexRecord(file, ["身份证", "签发机关", "110105199001011234"]);
  for (const field of ["content", "text", "ocrText", "excerpt", "bytes", "blob"]) {
    assert.ok(!(field in record), `记录不该有 ${field} 字段`);
  }
  assert.deepEqual(record.tokens, ["身份证", "签发机关", "110105199001011234"]);
  assert.equal(record.version, INDEX_VERSION);
});

test("词去重且截断到上限", () => {
  const many = Array.from({ length: MAX_STORED_TOKENS + 50 }, (_, i) => `w${i}`);
  const record = toIndexRecord(file, ["身份证", "身份证", ...many]);
  assert.equal(record.tokens.length, MAX_STORED_TOKENS);
  assert.equal(new Set(record.tokens).size, record.tokens.length);
});

test("大小、时间、版本任一变化即失效", () => {
  const record = toIndexRecord(file, ["身份证"]);
  assert.equal(isRecordStale(record, file), false, "同文件不该失效");
  assert.equal(isRecordStale(record, { ...file, sizeKB: 2401 }), true);
  assert.equal(isRecordStale(record, { ...file, modifiedAt: "2026-03-13 09:00" }), true);
  assert.equal(isRecordStale({ ...record, version: INDEX_VERSION - 1 }, file), true);
  assert.equal(isRecordStale(null, file), true);
});

test("读回时丢掉失效记录与孤儿记录，并如实计数", () => {
  const fresh = toIndexRecord(file, ["身份证"]);
  const stale = toIndexRecord(file, ["旧词"], { now: 1 });
  const orphan = toIndexRecord({ ...file, id: "/gone.jpg", name: "gone.jpg" }, ["x"]);
  const { tokens, counts } = recordsToTokenMap([fresh, { ...stale, sizeKB: 1 }, orphan], [file]);
  assert.deepEqual([...tokens.keys()], [file.id]);
  assert.deepEqual(tokens.get(file.id), ["身份证"]);
  assert.deepEqual(counts, { total: 1, fresh: 1, stale: 1, orphan: 1 });
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
