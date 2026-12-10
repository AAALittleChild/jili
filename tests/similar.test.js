/**
 * 相似文件测试。
 *
 * 两条底线：不能把自己算进结果；没有共同词的文件不能进来（否则就成了"随机推荐"）。
 */
import assert from "node:assert/strict";
import { findSimilar } from "../src/core/index.js";
import { SAMPLE_FILES } from "./fixtures.js";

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

const byName = (name) => SAMPLE_FILES.find((file) => file.name === name);

test("findSimilar: 找出发票之间的相似（共同词是「发票」）", () => {
  const target = byName("发票_上海酒店_2026-06.pdf");
  const similar = findSimilar(SAMPLE_FILES, target);
  const names = similar.map((item) => item.file.name);

  assert.ok(names.length > 0, "应有相似结果");
  assert.ok(names.includes("发票_北京出差_2025-11.pdf"), `应包含另一张发票，实际 ${JSON.stringify(names)}`);

  const sibling = similar.find((item) => item.file.name === "发票_北京出差_2025-11.pdf");
  assert.ok(sibling.sharedTokens.includes("发票"), `共同词应包含发票，实际 ${JSON.stringify(sibling.sharedTokens)}`);
});

test("findSimilar: 结果里不包含自己", () => {
  const target = byName("发票_上海酒店_2026-06.pdf");
  const similar = findSimilar(SAMPLE_FILES, target);
  assert.ok(!similar.some((item) => item.file.id === target.id), "自己不该出现在相似列表里");
});

test("findSimilar: 没有任何共同词的文件不进来", () => {
  const target = byName("演示视频_产品原型.mp4");
  const similar = findSimilar(SAMPLE_FILES, target);
  for (const item of similar) {
    assert.ok(item.score > 0, `${item.file.name} 分数应大于 0`);
    assert.ok(item.sharedTokens.length > 0, `${item.file.name} 必须有共同词`);
  }
});

test("findSimilar: 按分数降序排列", () => {
  const similar = findSimilar(SAMPLE_FILES, byName("身份证_正面.jpg"));
  for (let i = 1; i < similar.length; i += 1) {
    assert.ok(similar[i - 1].score >= similar[i].score, "应按相似度降序");
  }
});

test("findSimilar: limit 生效，默认最多 5 条", () => {
  const target = byName("身份证_正面.jpg");
  assert.ok(findSimilar(SAMPLE_FILES, target).length <= 5);
  assert.ok(findSimilar(SAMPLE_FILES, target, { limit: 1 }).length <= 1);
});

test("findSimilar: 目标为空或不在列表里时返回空数组，不抛错", () => {
  assert.deepEqual(findSimilar(SAMPLE_FILES, null), []);
  assert.deepEqual(findSimilar([], byName("身份证_正面.jpg")), []);
  assert.deepEqual(findSimilar(null, byName("身份证_正面.jpg")), []);
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
