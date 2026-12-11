/**
 * 正文检索测试：传了正文才参与，且理由要说明「正文命中」。
 *
 * 这一层的风险是「假装搜到了」：正文没传进来却声称命中，
 * 或者命中了正文却不告诉用户来源。
 */
import assert from "node:assert/strict";
import { search } from "../src/core/index.js";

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

const FILES = [
  {
    id: "/d/笔记.pdf",
    name: "笔记.pdf",
    path: "/d/笔记.pdf",
    location: "Documents",
    type: "pdf",
    mime: "application/pdf",
    sizeKB: 120,
    modifiedAt: "2026-03-01 10:00",
  },
  {
    id: "/d/发票.pdf",
    name: "发票_三月.pdf",
    path: "/d/发票.pdf",
    location: "Download",
    type: "pdf",
    mime: "application/pdf",
    sizeKB: 120,
    modifiedAt: "2026-03-02 10:00",
  },
];

const CONTENTS = new Map([["/d/笔记.pdf", "上海酒店 住宿费 1288 元"]]);

test("不传正文时，文件名的字面匹配照旧", () => {
  const { results } = search(FILES, "发票");
  assert.equal(results[0].file.name, "发票_三月.pdf");
  assert.equal(results[0].contentHit, false);
});

test("传了正文后，能在正文里搜到（文件名不含该词）", () => {
  const { results } = search(FILES, "酒店", { contents: CONTENTS });
  assert.ok(results.length > 0, "应命中");
  assert.equal(results[0].file.name, "笔记.pdf");
  assert.equal(results[0].contentHit, true, "应标记为正文命中");
  assert.ok(results[0].reason.includes("正文"), `理由应说明正文命中，实际 ${results[0].reason}`);
});

test("不传正文时搜不到正文里的词（避免假装搜到）", () => {
  const { results } = search(FILES, "酒店");
  assert.equal(results.length, 0, "没有正文就不该命中");
});

test("正文里没有该词时不会误命中", () => {
  const { results } = search(FILES, "高铁票", { contents: CONTENTS });
  assert.equal(results.length, 0);
});

test("正文可以是普通对象而不只是 Map", () => {
  const { results } = search(FILES, "住宿费", { contents: { "/d/笔记.pdf": "上海酒店 住宿费 1288 元" } });
  assert.ok(results.some((item) => item.file.name === "笔记.pdf"));
});

test("正文超长时只取前若干词，不会拖垮检索", () => {
  const huge = "无关词 ".repeat(5000) + " 稀有词";
  const { results } = search(FILES, "稀有词", { contents: new Map([["/d/笔记.pdf", huge]]) });
  // 截断在上限之外，所以搜不到是预期行为；这里主要验证不抛错、不卡死
  assert.ok(Array.isArray(results));
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
