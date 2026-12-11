/**
 * 报告补全测试：时间分布 / 重复文件 / 相似文件都要进报告，
 * 没算过的那块要如实写"未检测"，而不是省略或编造。
 */
import assert from "node:assert/strict";
import { renderReport, renderReportHtml } from "../src/ui/view.js";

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
  { id: "/a", name: "发票.pdf", path: "/a", location: "Download", type: "pdf", sizeKB: 120, modifiedAt: "2025-11-03 10:00" },
  { id: "/b", name: "合同.pdf", path: "/b", location: "Doc", type: "pdf", sizeKB: 240, modifiedAt: "2024-06-01 10:00" },
];

const RESULTS = [
  { file: FILES[0], score: 0.9, reason: "命中「发票」", meta: { level: "L3", rule: "r", tags: ["财务"] } },
];

const TIMELINE = {
  years: [
    { year: 2024, count: 1, months: [] },
    { year: 2025, count: 1, months: [] },
  ],
  total: 2,
  max: 1,
};

const DUPLICATES = {
  groups: [
    { sizeKB: 120, files: [FILES[0], { ...FILES[0], id: "/a2", name: "发票 副本.pdf" }] },
  ],
  totalWastedKB: 120,
  checkedFiles: 2,
  skippedFiles: 0,
};

const SIMILAR = {
  target: FILES[0],
  items: [{ file: FILES[1], score: 0.87, sharedTokens: ["发票", "报销"] }],
};

test("文本报告：包含时间分布、重复文件、相似文件三节", () => {
  const text = renderReport({
    files: FILES,
    results: RESULTS,
    query: "发票",
    timeline: TIMELINE,
    duplicates: DUPLICATES,
    similar: SIMILAR,
  });

  assert.ok(text.includes("时间分布"), "应有时间分布");
  assert.ok(text.includes("2025 年：1 个"), "应列出年份与数量");
  assert.ok(text.includes("重复文件"), "应有重复文件");
  assert.ok(text.includes("发票 副本.pdf"), "应列出重复文件里的具体文件");
  assert.ok(text.includes("相似文件"), "应有相似文件");
  assert.ok(text.includes("共同词：发票、报销"), "应说明相似的原因");
});

test("文本报告：没算过的部分如实写「未检测」", () => {
  const text = renderReport({ files: FILES, results: RESULTS, query: "" });

  assert.ok(text.includes("本次未检测"), "重复检测没跑过要说明");
  assert.ok(text.includes("选中某个文件"), "相似文件没选过要说明");
});

test("HTML 报告：三节都在，且没有外部资源", () => {
  const html = renderReportHtml({
    files: FILES,
    results: RESULTS,
    query: "发票",
    timeline: TIMELINE,
    duplicates: DUPLICATES,
    similar: SIMILAR,
  });

  assert.ok(html.includes("<h2>时间分布</h2>"), "应有时间分布");
  assert.ok(html.includes("<h2>重复文件</h2>"), "应有重复文件");
  assert.ok(html.includes("<h2>相似文件</h2>"), "应有相似文件");
  assert.ok(html.includes("可回收"), "应给出可回收空间");
  assert.ok(!html.includes("<link"), "报告不该有外链");
  assert.ok(!/src="http/.test(html), "报告不该引用外部脚本");
});

test("HTML 报告：没有重复时给出明确结论，而不是空白", () => {
  const html = renderReportHtml({
    files: FILES,
    results: [],
    duplicates: { groups: [], totalWastedKB: 0, checkedFiles: 2, skippedFiles: 0 },
  });

  assert.ok(html.includes("未发现重复"), "应明确说没发现重复");
});

test("HTML 报告：恶意文件名会被转义", () => {
  const evil = [{ id: "/x", name: '<img src=x onerror="alert(1)">.pdf', path: "/x", location: "Doc", type: "pdf", sizeKB: 1, modifiedAt: "2026-01-01 00:00" }];
  const html = renderReportHtml({
    files: evil,
    results: [],
    duplicates: { groups: [{ sizeKB: 1, files: evil }], totalWastedKB: 1, checkedFiles: 1, skippedFiles: 0 },
  });

  assert.ok(!html.includes('onerror="alert(1)"'), "文件名必须转义");
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
