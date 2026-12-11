/**
 * IDF 加权测试：罕见词应比「人人都有的词」更能决定相似度。
 */
import assert from "node:assert/strict";
import { findSimilar } from "../src/core/similar.js";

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

const makeFile = (id, name) => ({
  id,
  name,
  path: `/${name}`,
  location: "Documents",
  type: "pdf",
  mime: "",
  sizeKB: 10,
  modifiedAt: "2026-01-01 10:00",
});

// 10 个文件里，「发票」出现在 9 个（常见），「报销」只出现在 2 个（罕见）
const common = Array.from({ length: 8 }, (_, i) => makeFile(`/c${i}`, `发票_${i}.pdf`));
const rareOne = makeFile("/r1", "报销单_差旅.pdf");
const rareTwo = makeFile("/r2", "报销单_会议.pdf");
const target = makeFile("/t", "发票_报销.pdf");

const files = [...common, rareOne, rareTwo, target];

test("共同的罕见词 > 共同的常见词", () => {
  const results = findSimilar(files, target, { limit: 20 });
  const byName = new Map(results.map((item) => [item.file.name, item.score]));

  const rareScore = byName.get("报销单_差旅.pdf") ?? 0;
  const commonScore = Math.max(...common.map((file) => byName.get(file.name) ?? 0), 0);

  assert.ok(rareScore > 0, "与罕见词文件应有相似度");
  assert.ok(commonScore > 0, "与常见词文件也应有相似度");
  assert.ok(rareScore > commonScore, `罕见词应更高：rare=${rareScore.toFixed(3)} common=${commonScore.toFixed(3)}`);
});

test("共同词按稀有度排序：先列罕见词", () => {
  const results = findSimilar(files, target, { limit: 20 });
  const withRare = results.find((item) => item.file.name === "报销单_差旅.pdf");
  assert.ok(withRare, "应命中罕见词文件");
  assert.equal(withRare.sharedTokens[0], "报销", `首个共同词应为「报销」，实际 ${withRare.sharedTokens[0]}`);
});

test("完全相同的文件名仍得满分 1.00", () => {
  const twin = makeFile("/twin", "发票_报销.pdf");
  const results = findSimilar([target, twin], target, { limit: 5 });
  assert.equal(results.length, 1);
  assert.equal(Number(results[0].score.toFixed(2)), 1);
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
