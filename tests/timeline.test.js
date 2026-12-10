/**
 * 时间轴测试：聚合正确性 + 「点某个月份就能搜到那个月」。
 *
 * 时间轴的真正价值不是好看，而是**点下去能得到一条可解释的查询**，
 * 所以这里同时测聚合结果和它产出的查询。
 */
import assert from "node:assert/strict";
import { buildTimeline, parseQuery, search } from "../src/core/index.js";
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

// ---------------------------------------------------------------- 查询解析
test("parseQuery: 「2025年11月」解析出年份与月份", () => {
  const parsed = parseQuery("2025年11月");
  assert.equal(parsed.year, 2025);
  assert.equal(parsed.month, 11);
});

test("parseQuery: 不带月份时 month 为空（不影响旧查询）", () => {
  assert.equal(parseQuery("去年的发票").month, null);
  assert.equal(parseQuery("工资流水").month, null);
});

// ---------------------------------------------------------------- 聚合
test("buildTimeline: 按年、月归堆，且各月之和等于当年总数", () => {
  const { years, total } = buildTimeline(SAMPLE_FILES);
  assert.ok(years.length > 0, "应至少有一年");
  assert.equal(total, SAMPLE_FILES.length, "总数应等于文件数");

  const current = years.find((item) => item.year === YEAR);
  assert.ok(current, `应有 ${YEAR} 年`);
  const sum = current.months.reduce((acc, month) => acc + month.count, 0);
  assert.equal(sum, current.count, "月份之和应等于该年总数");
});

test("buildTimeline: 每月的等级计数之和等于该月文件数", () => {
  const { years } = buildTimeline(SAMPLE_FILES);
  for (const year of years) {
    for (const month of year.months) {
      const levels = month.levels.L1 + month.levels.L2 + month.levels.L3 + month.levels.L4;
      assert.equal(levels, month.count, `${year.year}-${month.month} 等级计数不符`);
    }
  }
});

test("buildTimeline: 月份按升序、年份按升序", () => {
  const { years } = buildTimeline(SAMPLE_FILES);
  for (let i = 1; i < years.length; i += 1) {
    assert.ok(years[i - 1].year < years[i].year, "年份应升序");
  }
  for (const year of years) {
    for (let i = 1; i < year.months.length; i += 1) {
      assert.ok(year.months[i - 1].month < year.months[i].month, "月份应升序");
    }
  }
});

test("buildTimeline: 空数据与坏日期不会炸", () => {
  assert.deepEqual(buildTimeline([]), { years: [], max: 0, total: 0 });
  const dirty = [{ name: "x.pdf", path: "/x", modifiedAt: "不是日期" }];
  assert.deepEqual(buildTimeline(dirty), { years: [], max: 0, total: 0 });
});

// ---------------------------------------------------------------- 点月即搜
test("search: 「2025年11月的发票」只返回该月的发票", () => {
  const { results } = search(SAMPLE_FILES, `${YEAR - 1}年11月的发票`);
  const names = results.map((item) => item.file.name);
  assert.ok(names.length > 0, "应有结果");
  assert.ok(
    names.every((name) => name.includes(`发票_北京出差_${YEAR - 1}-11`)),
    `只应返回该月发票，实际 ${JSON.stringify(names)}`,
  );
});

test("search: 月份约束生效时，反事实能提示「放宽月份」", () => {
  const { alternatives } = search(SAMPLE_FILES, `${YEAR - 1}年11月的发票`);
  assert.ok(
    alternatives.some((item) => item.drop === "month"),
    `应能提示放宽月份，实际 ${JSON.stringify(alternatives)}`,
  );
});

test("search: 只给年份也能筛出那一年（时间轴点年份柱要用）", () => {
  const { results } = search(SAMPLE_FILES, `${YEAR}年`);
  assert.ok(results.length > 0, "应有结果");
  assert.ok(
    results.every((item) => item.file.modifiedAt.startsWith(String(YEAR))),
    `应只返回 ${YEAR} 年的文件，实际 ${JSON.stringify(results.map((r) => r.file.name))}`,
  );
  const expected = SAMPLE_FILES.filter((file) => file.modifiedAt.startsWith(String(YEAR))).length;
  assert.equal(results.length, expected, `应返回该年全部 ${expected} 个文件`);
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
