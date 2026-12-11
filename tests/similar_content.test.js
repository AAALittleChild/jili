/**
 * 正文参与相似度。
 *
 * 两个动机：
 *  1. 用户点了「抽正文」，正文已经参与检索，但相似文件还只看文件名——
 *     两份内容相近、命名不同的扫描件互相看不见。
 *  2. 「同目录 + 同类型」不该被算成"很像"。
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

// 名字完全不同，但正文讲的是同一件事
const lease = makeFile("/a", "扫描件_0001.pdf");
const leaseCopy = makeFile("/b", "IMG_20260312.pdf");
const unrelated = makeFile("/c", "体检报告.pdf");
const files = [lease, leaseCopy, unrelated];

const contents = new Map([
  ["/a", "房屋租赁合同 甲方 乙方 租金 押金 租期 一年"],
  ["/b", "房屋租赁合同 甲方 乙方 租金 押金 租期 一年"],
  ["/c", "血常规 白细胞 血红蛋白 体检结论"],
]);

const scoreOf = (results, name) => results.find((item) => item.file.name === name)?.score ?? 0;

test("没有正文时，「同目录同类型」不该被当成相似", () => {
  const results = findSimilar(files, lease, { limit: 5 });
  for (const item of results) {
    assert.ok(item.score < 0.1, `${item.file.name} 分数应很低，实际 ${item.score.toFixed(3)}`);
    assert.deepEqual(item.sharedTokens, [], "没有内容共同点时不该编造");
  }
});

test("传了正文后，内容相同的扫描件能被认出来", () => {
  const results = findSimilar(files, lease, { limit: 5, contents });

  assert.ok(scoreOf(results, "IMG_20260312.pdf") > 0.3, `应识别出同一份合同，实际 ${scoreOf(results, "IMG_20260312.pdf").toFixed(3)}`);
  assert.ok(scoreOf(results, "IMG_20260312.pdf") > scoreOf(results, "体检报告.pdf"), "内容无关的应该排后面");
});

test("共同词来自正文，且看得懂", () => {
  const results = findSimilar(files, lease, { limit: 5, contents });
  const match = results.find((item) => item.file.name === "IMG_20260312.pdf");

  assert.ok(match, "应命中");
  assert.ok(match.sharedTokens.length > 0, "应能说明共同点");
  const expected = ["合同", "押金", "租金", "租赁", "房屋"];
  assert.ok(
    match.sharedTokens.some((token) => expected.includes(token)),
    `共同词应来自正文，实际 ${match.sharedTokens.join(",")}`,
  );
});

test("正文变了，结果跟着变（不吃旧缓存）", () => {
  const changed = new Map(contents);
  changed.set("/b", "血常规 白细胞 血红蛋白 体检结论");

  const results = findSimilar(files, lease, { limit: 5, contents: changed });
  assert.ok(scoreOf(results, "IMG_20260312.pdf") < 0.1, "正文换掉后不该还相似");
});

test("正文是普通对象也可以", () => {
  const results = findSimilar(files, lease, { limit: 5, contents: Object.fromEntries(contents) });
  assert.ok(scoreOf(results, "IMG_20260312.pdf") > 0.3);
});

test("没有正文映射时按空处理，不抛错", () => {
  assert.ok(Array.isArray(findSimilar(files, lease, { limit: 5, contents: null })));
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
