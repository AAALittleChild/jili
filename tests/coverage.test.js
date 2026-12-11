/**
 * 覆盖率计算函数的测试：区间合并、比例计算、空输入。
 */
import assert from "node:assert/strict";
import { mergeRanges, coverageOfScript, summarize } from "../scripts/coverage-lib.mjs";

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

test("mergeRanges: 重叠区间合并", () => {
  assert.deepEqual(mergeRanges([{ start: 0, end: 10 }, { start: 5, end: 20 }]), [{ start: 0, end: 20 }]);
});

test("mergeRanges: 相邻区间合并", () => {
  assert.deepEqual(mergeRanges([{ start: 0, end: 5 }, { start: 5, end: 9 }]), [{ start: 0, end: 9 }]);
});

test("mergeRanges: 分离区间保持分离", () => {
  assert.deepEqual(mergeRanges([{ start: 10, end: 20 }, { start: 0, end: 5 }]), [
    { start: 0, end: 5 },
    { start: 10, end: 20 },
  ]);
});

test("mergeRanges: 非法输入被忽略", () => {
  assert.deepEqual(mergeRanges([null, { start: 5, end: 5 }, { start: "x", end: 3 }]), []);
  assert.deepEqual(mergeRanges(null), []);
});

test("coverageOfScript: 外层覆盖、内层未执行时，未执行部分不算覆盖", () => {
  const script = {
    functions: [
      { ranges: [{ startOffset: 0, endOffset: 100, count: 1 }, { startOffset: 40, endOffset: 60, count: 0 }] },
    ],
  };
  const stats = coverageOfScript(script, 100);
  assert.equal(stats.total, 100);
  assert.equal(stats.covered, 80, "40–60 这 20 个字符没跑过，不能算覆盖");
  assert.equal(Number(stats.ratio.toFixed(2)), 0.8);
});

test("coverageOfScript: 只有部分区间被执行", () => {
  const script = {
    functions: [{ ranges: [{ startOffset: 0, endOffset: 40, count: 1 }, { startOffset: 40, endOffset: 100, count: 0 }] }],
  };
  const stats = coverageOfScript(script, 100);
  assert.equal(stats.covered, 40);
  assert.equal(stats.ratio, 0.4);
});

test("coverageOfScript: 空脚本不会除零", () => {
  assert.deepEqual(coverageOfScript({}, 0), { total: 0, covered: 0, ratio: 0 });
});

test("summarize: 按字符数合并，而不是按文件平均", () => {
  const stats = summarize([
    { total: 100, covered: 100 },
    { total: 900, covered: 0 },
  ]);
  assert.equal(stats.total, 1000);
  assert.equal(stats.covered, 100);
  assert.equal(Number(stats.ratio.toFixed(2)), 0.1);
});

test("summarize: 全空时比例为 0", () => {
  assert.deepEqual(summarize([]), { total: 0, covered: 0, ratio: 0 });
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
