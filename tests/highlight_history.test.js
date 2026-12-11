/**
 * 命中词高亮 + 最近搜索的界面测试。
 */
import assert from "node:assert/strict";
import { renderResultCards, highlight, renderHistory } from "../src/ui/view.js";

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

const FILE = {
  id: "/a",
  name: "工商银行_工资流水.pdf",
  path: "/a",
  location: "Download",
  type: "pdf",
  sizeKB: 100,
  modifiedAt: "2026-03-02 10:00",
};

const RESULT = {
  file: FILE,
  score: 0.87,
  reason: "命中「工资」「流水」",
  matchedTokens: ["工资", "流水"],
  meta: { level: "L3", rule: "r", tags: ["财务"] },
};

test("结果里的命中词被 <mark> 包起来", () => {
  const html = renderResultCards([RESULT], -1);
  assert.ok(html.includes("<mark>工资</mark>"), `文件名应高亮，实际 ${html.slice(0, 220)}`);
  assert.ok(html.includes("<mark>流水</mark>"), "理由里的命中词也应高亮");
});

test("没有命中词时不高亮、不报错", () => {
  const html = renderResultCards([{ ...RESULT, matchedTokens: [] }], -1);
  assert.ok(!html.includes("<mark>"), "不该出现 mark");
});

test("高亮不会破坏转义（不会被注入）", () => {
  const evil = { ...RESULT, file: { ...FILE, name: '<img src=x onerror=alert(1)>发票.pdf' } };
  const html = renderResultCards([evil], -1);
  assert.ok(!html.includes("<img"), "标签必须被转义");
  assert.ok(html.includes("&lt;img"), "应显示转义后的文本");
});

test("highlight 长词优先，避免把词切碎", () => {
  const html = highlight("发票抬头", ["发票", "发票抬头"]);
  assert.equal((html.match(/<mark>/g) ?? []).length, 1, "应整体高亮一次");
  assert.ok(html.includes("<mark>发票抬头</mark>"));
});

test("最近搜索渲染成可点击的标签", () => {
  const html = renderHistory(["去年的发票", "工资流水"]);
  assert.ok(html.includes('data-history="去年的发票"'), "应可直接点击重跑");
  assert.ok(html.includes("清空"), "应有清空入口");
});

test("没有历史时不渲染区块", () => {
  assert.equal(renderHistory([]), "");
  assert.equal(renderHistory(null), "");
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
