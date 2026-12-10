/**
 * 「查询辅助」测试：反事实解释 + 错字纠正。
 *
 * 这两件事的价值是一样的——**告诉用户"你差一点就搜到了"**。
 * 现有实现只解释了"为什么在"，这里补上"为什么不在"。
 */
import assert from "node:assert/strict";
import { search } from "../src/core/index.js";
import { suggestCorrection } from "../src/core/text.js";
import { SAMPLE_FILES } from "./fixtures.js";

const YEAR = new Date().getFullYear();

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

// ---------------------------------------------------------------- 错字纠正
test("suggestCorrection: 「发漂」纠正为「发票」", () => {
  assert.equal(suggestCorrection("发漂"), "发票");
});

test("suggestCorrection: 「身份正」纠正为「身份证」", () => {
  assert.equal(suggestCorrection("身份正"), "身份证");
});

// 线上实测发现的 bug：多词查询被"纠正"成它的一个片段（去年的发票 → 去年的）
test("suggestCorrection: 已能被词典完整切分的查询不做纠正", () => {
  assert.equal(suggestCorrection("去年的发票"), null);
  assert.equal(suggestCorrection("工资流水"), null);
  assert.equal(suggestCorrection("项目周报"), null);
});

test("suggestCorrection: 建议不会把查询本身的一部分当成纠错", () => {
  const suggested = suggestCorrection("去年的发票");
  assert.ok(!suggested || !"去年的发票".includes(suggested), `建议不应是原查询的子串`);
});

test("suggestCorrection: 本来就对的不返回建议", () => {
  assert.equal(suggestCorrection("发票"), null);
  assert.equal(suggestCorrection("身份证"), null);
});

test("suggestCorrection: 空串与无意义输入返回 null，不抛错", () => {
  assert.equal(suggestCorrection(""), null);
  assert.equal(suggestCorrection("   "), null);
  assert.equal(suggestCorrection("zzzz"), null);
});

test("suggestCorrection: 差太远时不给建议（避免乱猜）", () => {
  assert.equal(suggestCorrection("量子纠缠"), null);
});

// ---------------------------------------------------------------- 反事实
test("search: 存在被年份筛掉的候选时，给出「放宽年份」的反事实", () => {
  const { results, alternatives } = search(SAMPLE_FILES, "去年的发票");
  assert.ok(results.length > 0, "基础查询应有结果");
  const byYear = alternatives.find((item) => item.drop === "year");
  assert.ok(byYear, `应给出放宽年份的建议，实际 ${JSON.stringify(alternatives)}`);
  assert.ok(byYear.extra >= 1, `放宽后应多出结果，实际 ${byYear.extra}`);
});

test("search: 没有约束时不编造反事实", () => {
  const { alternatives } = search(SAMPLE_FILES, "发票");
  assert.deepEqual(alternatives, []);
});

test("search: 反事实带可直接展示的标签", () => {
  const { alternatives } = search(SAMPLE_FILES, "去年的发票");
  const byYear = alternatives.find((item) => item.drop === "year");
  assert.ok(byYear.label.includes(String(YEAR - 1)), `标签应含年份，实际 ${byYear.label}`);
});

test("search: ignore 选项可跳过单个约束（供「放宽」标签使用）", () => {
  const { results } = search(SAMPLE_FILES, "去年的发票", { ignore: ["year"] });
  const names = results.map((r) => r.file.name);
  assert.ok(
    names.some((name) => name.includes("上海酒店")),
    `放宽年份后应包含今年那张发票，实际 ${JSON.stringify(names)}`,
  );
});

test("search: 不 ignore 时该约束仍然生效（防止选项写反）", () => {
  const names = search(SAMPLE_FILES, "去年的发票").results.map((r) => r.file.name);
  assert.ok(
    !names.some((name) => name.includes("上海酒店")),
    `默认应排除今年发票，实际 ${JSON.stringify(names)}`,
  );
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
