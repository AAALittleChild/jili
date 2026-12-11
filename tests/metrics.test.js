/**
 * 检索指标测试：名次、Recall@K、MRR。
 *
 * 这类指标最容易错在边界：没命中算不算、K 是闭区间还是开区间、除的是总数还是命中数。
 */
import assert from "node:assert/strict";
import { rankOf, recallAtK, meanReciprocalRank } from "../src/core/metrics.js";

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

const entry = (name) => ({ file: { name } });

test("rankOf: 返回 1 开始的名次，没命中返回 0", () => {
  const results = [entry("a.pdf"), entry("b.pdf"), entry("c.pdf")];
  assert.equal(rankOf(results, "a.pdf"), 1);
  assert.equal(rankOf(results, "c.pdf"), 3);
  assert.equal(rankOf(results, "d.pdf"), 0);
  assert.equal(rankOf([], "a.pdf"), 0);
});

test("recallAtK: 前 K 名命中才算，K 是闭区间", () => {
  assert.equal(recallAtK([1, 5, 6, 0], 5), 0.5, "第 5 名算命中，第 6 名不算");
  assert.equal(recallAtK([1, 2, 3], 5), 1);
  assert.equal(recallAtK([], 5), 0);
});

test("recallAtK: 分母是查询总数，不是命中数", () => {
  assert.equal(recallAtK([1, 0, 0, 0], 5), 0.25);
});

test("meanReciprocalRank: 第 1 名得 1，第 2 名得 0.5，没命中得 0", () => {
  assert.equal(meanReciprocalRank([1]), 1);
  assert.equal(meanReciprocalRank([2]), 0.5);
  assert.equal(meanReciprocalRank([1, 2, 0]), (1 + 0.5 + 0) / 3);
  assert.equal(meanReciprocalRank([]), 0);
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
