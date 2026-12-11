/**
 * 无障碍测试：焦点可见、状态可读、列表语义、面板开合状态。
 *
 * 这些属性不影响"看起来对不对"，但决定键盘用户和读屏用户能不能用。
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
    this.attributes = new Map();
  }
  addEventListener(type, fn) {
    (this.handlers[type] ??= []).push(fn);
  }
  insertAdjacentHTML(_position, html) {
    this.innerHTML += html;
  }
  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }
  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }
  removeAttribute(name) {
    this.attributes.delete(name);
  }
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

const { renderFileList } = await import("../src/ui/view.js");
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
const CSS = readFileSync(join(ROOT, "src/ui/styles.css"), "utf8");

test("搜索框有可读名称", () => {
  assert.match(HTML, /id="q"[^>]*aria-label="[^"]+"/, "搜索框应有 aria-label");
});

test("状态提示是 live region（读屏能听到结果变化）", () => {
  assert.match(HTML, /id="note"[^>]*role="status"/, "note 应是 status");
  assert.match(HTML, /id="note"[^>]*aria-live="polite"/, "应设 aria-live");
});

test("每个面板开关都声明了 aria-expanded 与 aria-controls", () => {
  for (const [buttonId, panelId] of [
    ["btn-more", "more-panel"],
    ["btn-rules", "rules"],
    ["btn-replay", "replay"],
    ["btn-ai", "ai"],
    ["btn-help", "help"],
  ]) {
    const tag = new RegExp(`<button id="${buttonId}"[^>]*>`);
    const match = HTML.match(tag);
    assert.ok(match, `找不到按钮 ${buttonId}`);
    assert.ok(match[0].includes('aria-expanded="false"'), `${buttonId} 缺少 aria-expanded`);
    assert.ok(match[0].includes(`aria-controls="${panelId}"`), `${buttonId} 应指向 ${panelId}`);
    assert.ok(HTML.includes(`id="${panelId}"`), `面板 ${panelId} 不存在`);
  }
});

test("文件清单有 listbox 语义，条目是 option 且标出选中态", () => {
  const files = [
    { id: "/a", name: "a.pdf", path: "/a", location: "Doc", type: "pdf", sizeKB: 10, modifiedAt: "2026-01-01 10:00" },
    { id: "/b", name: "b.pdf", path: "/b", location: "Doc", type: "pdf", sizeKB: 10, modifiedAt: "2026-01-01 10:00" },
  ];

  const html = renderFileList(files, 1, 200);
  assert.ok(html.includes('role="listbox"'), "容器应有 role=listbox");
  assert.ok(html.includes('aria-label="文件清单"'), "容器应有可读名称");
  assert.ok((html.match(/role="option"/g) ?? []).length === 2, "每行都应是 option");
  assert.ok(html.includes('aria-selected="true"'), "当前行应标为选中");
  assert.ok(html.includes('aria-activedescendant="file-row-1"'), "应指向当前行");
});

test("焦点样式可见（深色背景下浏览器默认轮廓不够）", () => {
  assert.ok(CSS.includes(":focus-visible"), "应有 :focus-visible 样式");
  assert.ok(/:focus-visible\s*\{[^}]*outline/.test(CSS), "焦点应有 outline");
});

test("点「规则」后 aria-expanded 变成 true，再点回 false", () => {
  getById("rules").hidden = true;

  getById("btn-rules").handlers.click[0]();
  assert.equal(getById("btn-rules").getAttribute("aria-expanded"), "true", "展开后应为 true");

  getById("btn-rules").handlers.click[0]();
  assert.equal(getById("btn-rules").getAttribute("aria-expanded"), "false", "收起后应为 false");
});

test("点「帮助」后 aria-expanded 同步更新", () => {
  getById("help").hidden = true;

  getById("btn-help").handlers.click[0]();
  assert.equal(getById("btn-help").getAttribute("aria-expanded"), "true");
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
