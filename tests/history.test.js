/**
 * 搜索历史测试：去重、顺序、上限、脏数据清洗。
 */
import assert from "node:assert/strict";
import { addHistory, normalizeHistory, HISTORY_LIMIT } from "../src/core/history.js";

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

test("新查询排最前", () => {
  assert.deepEqual(addHistory(["发票", "合同"], "护照"), ["护照", "发票", "合同"]);
});

test("重复查询会被提到最前，不重复堆积", () => {
  assert.deepEqual(addHistory(["发票", "合同", "护照"], "合同"), ["合同", "发票", "护照"]);
});

test("空查询被忽略，原样返回副本", () => {
  const base = ["发票"];
  const result = addHistory(base, "   ");
  assert.deepEqual(result, ["发票"]);
  assert.notEqual(result, base, "应返回新数组，不修改入参");
});

test("超过上限时丢弃最旧的", () => {
  const full = Array.from({ length: HISTORY_LIMIT }, (_, i) => `q${i}`);
  const result = addHistory(full, "新查询");
  assert.equal(result.length, HISTORY_LIMIT);
  assert.equal(result[0], "新查询");
  assert.ok(!result.includes(`q${HISTORY_LIMIT - 1}`), "最旧的一条应被挤掉");
});

test("查询会去掉首尾空格", () => {
  assert.deepEqual(addHistory([], "  发票  "), ["发票"]);
});

test("非法输入不抛错", () => {
  assert.deepEqual(addHistory(null, "发票"), ["发票"]);
  assert.deepEqual(addHistory(["发票"], null), ["发票"]);
  assert.deepEqual(addHistory(undefined, undefined), []);
});

test("normalizeHistory: 清洗 localStorage 里的脏数据", () => {
  assert.deepEqual(normalizeHistory(null), []);
  assert.deepEqual(normalizeHistory("发票"), []);
  assert.deepEqual(normalizeHistory([1, "发票", "  ", "发票", "合同"]), ["发票", "合同"]);
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
