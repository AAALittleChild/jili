/**
 * 配色与可读性测试。
 *
 * 手机上报过「字体是黑的、跟背景糊成一片」——根因通常是外部样式没生效，
 * 或表单控件没继承颜色。这里守住三条兜底。
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const HTML = readFileSync(join(ROOT, "index.html"), "utf8");
const CSS = readFileSync(join(ROOT, "src/ui/styles.css"), "utf8");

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

test("index.html 里有内联兜底样式，且出现在外链样式之前", () => {
  const inlineIndex = HTML.indexOf("<style>");
  const linkIndex = HTML.indexOf('rel="stylesheet"');
  assert.ok(inlineIndex > 0, "应有内联 <style>");
  assert.ok(inlineIndex < linkIndex, "内联样式应在外链之前，才能先兜住底色");
});

test("兜底样式写明深色背景与浅色文字", () => {
  const style = HTML.slice(HTML.indexOf("<style>"), HTML.indexOf("</style>"));
  assert.ok(style.includes("background: #0b0f16"), "应兜底深色背景");
  assert.ok(style.includes("color: #e6edf6"), "应兜底浅色文字");
  assert.ok(style.includes("input"), "表单控件也要兜底，否则输入框会是黑字");
});

test("声明 color-scheme: dark（表单控件与滚动条按深色渲染）", () => {
  assert.ok(HTML.includes('name="color-scheme"'), "应有 meta color-scheme");
  assert.ok(/color-scheme:\s*dark/.test(CSS), "CSS 里应声明 color-scheme: dark");
});

test("占位符颜色有定义，否则会被 UA 渲染成看不清的灰", () => {
  assert.ok(/::placeholder\s*\{[^}]*color:/.test(CSS), "应定义 ::placeholder 颜色");
});

test("body 的正文色是浅色变量", () => {
  const bodyBlock = CSS.slice(CSS.indexOf("body {"), CSS.indexOf("body {") + 400);
  assert.ok(bodyBlock.includes("color: var(--text)"), "body 应使用 --text");
  assert.ok(/--text:\s*#e6edf6/.test(CSS), "--text 应是浅色");
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
