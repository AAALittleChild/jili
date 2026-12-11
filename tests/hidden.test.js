/**
 * 隐藏面板必须真的隐藏。
 *
 * 这条测试来自一个真实事故：给面板写了 `display: grid`，
 * 结果盖掉了浏览器默认的 `[hidden] { display: none }`，
 * 菜单和遮罩常驻页面，把整页压暗。
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CSS = readFileSync(join(ROOT, "src/ui/styles.css"), "utf8");
const HTML = readFileSync(join(ROOT, "index.html"), "utf8");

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

test("存在 [hidden] 强制隐藏规则，且用了 !important", () => {
  assert.match(CSS, /\[hidden\]\s*\{[^}]*display:\s*none\s*!important/, "缺少强制隐藏规则");
});

test("面板样式确实声明了 display —— 这正是需要 !important 的原因", () => {
  // 用 lastIndexOf 避开注释里提到的同名选择器
  const block = CSS.slice(CSS.lastIndexOf(".menu-panel {"));
  assert.match(block.slice(0, 300), /display:\s*grid/, "菜单面板应为 grid 布局");
  assert.match(CSS, /\[hidden\]\s*\{[^}]*!important/, "因此必须有 !important 兜底");
});

test("所有本该默认隐藏的面板都带 hidden 属性", () => {
  for (const id of ["menu", "menu-backdrop", "rules", "ai", "help"]) {
    const tag = new RegExp(`id="${id}"[^>]*>`);
    const match = HTML.match(tag);
    assert.ok(match, `找不到 #${id}`);
    assert.ok(match[0].includes("hidden"), `#${id} 应默认隐藏`);
  }
});

test("菜单里的按钮有可点面积（不被压缩成一条线）", () => {
  assert.match(CSS, /\.menu-panel button\s*\{[^}]*padding:/, "菜单按钮应有内边距");
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
