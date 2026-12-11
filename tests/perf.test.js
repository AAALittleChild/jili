/**
 * 缓存相关测试。
 *
 * 缓存最容易出的不是"慢"，而是"脏"：文件内容变了、规则改了、正文换了，
 * 结果却还是旧的。所以这里主要测「什么时候必须失效」。
 */
import assert from "node:assert/strict";
import { search, setCustomRules } from "../src/core/index.js";
import { classifyFile, getRulesVersion } from "../src/core/rules.js";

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

const makeFile = (id, name, extra = {}) => ({
  id,
  name,
  path: `/${name}`,
  location: "Documents",
  type: "pdf",
  mime: "",
  sizeKB: 100,
  modifiedAt: "2026-01-01 10:00",
  ...extra,
});

test("classifyFile: 同一个文件多次分类返回同一个对象（命中缓存）", () => {
  const file = makeFile("/a", "身份证.jpg");
  const first = classifyFile(file);
  const second = classifyFile(file);
  assert.equal(first, second, "应返回同一个缓存对象");
  assert.equal(first.level, "L4");
});

test("classifyFile: 改自定义规则后缓存必须失效", () => {
  const file = makeFile("/b", "门禁卡.pdf");
  const before = classifyFile(file);
  assert.equal(before.level, "L1");

  const versionBefore = getRulesVersion();
  setCustomRules([{ level: "L4", words: ["门禁卡"] }]);
  try {
    assert.notEqual(getRulesVersion(), versionBefore, "规则版本号应变化");
    const after = classifyFile(file);
    assert.equal(after.level, "L4", "规则改动后应立即生效，不能吃旧缓存");
  } finally {
    setCustomRules([]);
  }
});

test("search: 换了一批同名文件对象，结果要用新数据", () => {
  const first = [makeFile("/x", "发票_一月.pdf")];
  const second = [makeFile("/x", "合同_二月.pdf")];

  const a = search(first, "发票");
  const b = search(second, "发票");

  assert.ok(a.results.length > 0, "第一次应命中");
  assert.equal(b.results.length, 0, "换了文件后不应命中旧结果");
});

test("search: 正文变了，正文检索结果要跟着变", () => {
  const files = [makeFile("/c", "笔记.txt")];

  const withOld = search(files, "酒店", { contents: new Map([["/c", "上海酒店"]]) });
  assert.ok(withOld.results.length > 0, "旧正文应命中");

  const withNew = search(files, "酒店", { contents: new Map([["/c", "北京饭店"]]) });
  assert.equal(withNew.results.length, 0, "新正文不含该词，不能吃旧缓存");
});

test("search: 同一输入重复调用结果稳定", () => {
  const files = [makeFile("/d", "发票_十二月.pdf")];
  const a = search(files, "发票");
  const b = search(files, "发票");
  assert.deepEqual(
    a.results.map((item) => item.file.name),
    b.results.map((item) => item.file.name),
  );
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
