/**
 * 相似度「共同点」的措辞 + 报告版本号。
 *
 * 这两条都来自真实导出的报告：共同词里出现了 pdf / download，
 * 报告里也看不出是哪个版本生成的。
 */
import assert from "node:assert/strict";
import { findSimilar } from "../src/core/similar.js";
import { sharedText, renderReport, renderReportHtml } from "../src/ui/view.js";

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

const makeFile = (id, name, location = "Download", type = "pdf") => ({
  id,
  name,
  path: `/${name}`,
  location,
  type,
  mime: "",
  sizeKB: 10,
  modifiedAt: "2026-01-01 10:00",
});

test("共同词里不再出现类型/位置（pdf、download）", () => {
  const a = makeFile("/a", "发票_一月.pdf");
  const b = makeFile("/b", "发票_二月.pdf");
  const results = findSimilar([a, b], a, { limit: 5 });

  assert.equal(results.length, 1);
  assert.ok(!results[0].sharedTokens.includes("pdf"), "不该把 pdf 当成共同点");
  assert.ok(!results[0].sharedTokens.includes("download"), "不该把 download 当成共同点");
  assert.ok(results[0].sharedTokens.includes("发票"), "真正有辨识度的词要留下");
});

test("只剩类型/位置相同时，如实说明而不是硬凑", () => {
  const a = makeFile("/a", "发票.pdf");
  const b = makeFile("/b", "合同.pdf");
  const results = findSimilar([a, b], a, { limit: 5 });

  assert.equal(results.length, 1, "类型相同仍应有相似度");
  assert.deepEqual(results[0].sharedTokens, [], "没有共同内容词");
  assert.equal(sharedText(results[0]), "仅类型或位置相同");
});

test("有共同词时照常展示", () => {
  assert.equal(sharedText({ sharedTokens: ["发票", "报销"] }), "共同词：发票、报销");
});

const FILES = [makeFile("/a", "发票.pdf")];

test("文本报告带上生成版本", () => {
  const text = renderReport({ files: FILES, results: [], query: "发票", version: "2026.12.11-99" });
  assert.ok(text.includes("2026.12.11-99"), "应写明生成版本");
});

test("HTML 报告带上生成版本，且无外链", () => {
  const html = renderReportHtml({ files: FILES, results: [], query: "发票", version: "2026.12.11-99" });
  assert.ok(html.includes("生成版本"), "应有版本标签");
  assert.ok(html.includes("2026.12.11-99"));
  assert.ok(!html.includes("<link"), "仍不应有外链");
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
