/**
 * 乱命名评测集的完整性：这套尺子本身必须先站得住。
 *
 * 最关键的守卫是第 1 条：**文件名里绝不能出现查询词**。
 * 只要有一个文件的名字泄露了答案，整套数字就失去意义——
 * 它又会退化成"测文件名"，而不是"测内容"。
 */
import assert from "node:assert/strict";
import { search, rankOf } from "../src/core/index.js";
import { CONTENT_EVAL_ID, MESSY_FILES, messyContents, messyCases } from "../src/core/evalsetMessy.js";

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

const CASES = messyCases();
const CONTENTS = messyContents();

test("文件名单里不含任何查询词（否则这套尺子退化成文件名评测）", () => {
  for (const { query, expect } of CASES) {
    const file = MESSY_FILES.find((item) => item.name === expect);
    assert.ok(file, `期望文件不存在：${expect}`);
    assert.equal(
      file.name.toLowerCase().includes(query.toLowerCase()),
      false,
      `文件名泄露了答案：${file.name} 含「${query}」`,
    );
  }
});

test("每个文件都有内容文本，且 id 唯一", () => {
  const ids = new Set();
  for (const file of MESSY_FILES) {
    assert.ok(!ids.has(file.id), `id 重复：${file.id}`);
    ids.add(file.id);
    assert.ok(String(file.content ?? "").length >= 10, `内容太短，无法支撑查询：${file.name}`);
  }
  assert.equal(CONTENTS.size, MESSY_FILES.length);
});

test("评测集身份固定：改名要让账本知道", () => {
  assert.equal(CONTENT_EVAL_ID, "eval-messy-13q@v1");
  assert.equal(CASES.length, 13);
  assert.equal(MESSY_FILES.length, 13);
});

test("基线（只搜文件名）在这套数据上必须全线失败", () => {
  for (const { query, expect } of CASES) {
    const needle = query.toLowerCase();
    const hits = MESSY_FILES.filter((file) => file.name.toLowerCase().includes(needle));
    assert.equal(hits.length, 0, `基线居然命中了：${query} → ${hits.map((f) => f.name).join(",")}`);
    assert.ok(expect.length > 0);
  }
});

test("内容进索引后，13 条查询全部 Top-1 命中", () => {
  const misses = [];
  for (const { query, expect } of CASES) {
    const result = search(MESSY_FILES, query, { contents: CONTENTS });
    const rank = rankOf(result.results, expect);
    if (rank !== 1) misses.push(`${query} → ${rank || "未命中"}`);
  }
  assert.deepEqual(misses, [], `未达 Top-1：${misses.join("；")}`);
});

test("结果必须给出命中词，不能只排序不给依据", () => {
  for (const { query } of CASES) {
    const first = search(MESSY_FILES, query, { contents: CONTENTS }).results[0];
    assert.ok(first, `${query} 无结果`);
    assert.ok(first.matchedTokens.length > 0, `${query} 的结果没有命中词，等于说不出依据`);
  }
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
