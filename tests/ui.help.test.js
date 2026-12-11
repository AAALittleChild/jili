/**
 * 帮助面板的界面测试：默认收起，打开后有快捷键、隐私边界、已知限制。
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

class FakeElement {
  constructor(id) {
    this.id = id;
    this.innerHTML = "";
    this.textContent = "";
    this.value = "";
    this.hidden = false;
    this.handlers = {};
  }
  addEventListener(type, fn) {
    (this.handlers[type] ??= []).push(fn);
  }
  insertAdjacentHTML(_position, html) {
    this.innerHTML += html;
  }
  getAttribute() {
    return null;
  }
  setAttribute() {}
  classList = { toggle: () => false, contains: () => false };
  click() {}
}

const elements = new Map();
const getById = (id) => {
  if (!elements.has(id)) elements.set(id, new FakeElement(id));
  return elements.get(id);
};

globalThis.document = {
  getElementById: getById,
  addEventListener() {},
  createElement: () => new FakeElement("created"),
};
globalThis.window = {};

await import("../src/ui/main.js");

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

const HTML = readFileSync(join(ROOT, "index.html"), "utf8");

test("默认收起：index.html 里就带 hidden", () => {
  assert.match(HTML, /<section id="help"[^>]*hidden/, "帮助面板在 HTML 里应默认隐藏");
});

test("点「帮助」打开，并写入版本号", () => {
  // 假 DOM 不会自动应用 HTML 的 hidden 属性，这里手动对齐
  getById("help").hidden = true;

  getById("btn-help").handlers.click[0]();

  assert.equal(getById("help").hidden, false, "应展开");
  assert.match(getById("help-version").textContent, /^v\d{4}\./, "应显示版本号");
});

test("再点一次收起", () => {
  getById("btn-help").handlers.click[0]();
  assert.equal(getById("help").hidden, true, "应收起");
});

test("帮助内容覆盖快捷键、隐私边界、已知限制", () => {
  assert.ok(HTML.includes("键盘"), "应包含快捷键说明");
  assert.ok(HTML.includes("隐私边界"), "应说明隐私边界");
  assert.ok(HTML.includes("目前做不到"), "应如实写已知限制");
  assert.ok(HTML.includes("PDF"), "应写明 PDF 正文不支持");
  assert.ok(HTML.includes("手机"), "应写明手机不能选文件夹");
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
