/**
 * 左上角 ≡ 悬浮菜单：开、关、点外部关闭、点条目后自动收起。
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const HTML = readFileSync(fileURLToPath(new URL("../index.html", import.meta.url)), "utf8");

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

const menu = () => getById("menu");
const button = () => getById("btn-menu");

test("点 ≡ 打开菜单，按需再点关闭", () => {
  menu().hidden = true;

  button().handlers.click[0]();
  assert.equal(menu().hidden, false, "应打开");
  assert.equal(button().getAttribute("aria-expanded"), "true");
  assert.equal(button().getAttribute("aria-label"), "关闭功能菜单", "标签应随状态变化");

  button().handlers.click[0]();
  assert.equal(menu().hidden, true, "应关闭");
  assert.equal(button().getAttribute("aria-expanded"), "false");
});

test("点背景遮罩关闭菜单", () => {
  menu().hidden = true;
  button().handlers.click[0]();
  assert.equal(menu().hidden, false);

  getById("menu-backdrop").handlers.click[0]();
  assert.equal(menu().hidden, true, "点外部应关闭");
});

test("点菜单里的某项后自动收起", () => {
  menu().hidden = true;
  button().handlers.click[0]();
  assert.equal(menu().hidden, false);

  const handler = getById("menu").handlers.click[0];
  handler({ target: { closest: (selector) => (selector === "button" ? {} : null) } });

  assert.equal(menu().hidden, true, "点条目应把菜单收起");
});

test("点分组标题只展开/收起分组，不关掉整个菜单", () => {
  menu().hidden = true;
  button().handlers.click[0]();
  assert.equal(menu().hidden, false);

  const handler = getById("menu").handlers.click[0];
  // 分组标题是 <summary>，不是 <button>
  handler({ target: { closest: (selector) => (selector === "button" ? null : { tagName: "SUMMARY" }) } });

  assert.equal(menu().hidden, false, "点分组标题不该关闭菜单");
});

test("二级菜单：四个分组各自收着对应的功能", () => {
  const groups = [...HTML.matchAll(/<details class="menu-group">\s*<summary>([^<]+)<\/summary>([\s\S]*?)<\/details>/g)];
  assert.equal(groups.length, 4, `应有 4 个分组，实际 ${groups.length}`);

  const labels = groups.map((match) => match[1].trim());
  assert.deepEqual(labels, ["数据", "内容", "检索", "关于"]);

  const expected = {
    数据: ["btn-sample", "btn-export"],
    内容: ["btn-content", "btn-dup"],
    检索: ["btn-rules", "btn-replay", "btn-ai"],
    关于: ["btn-help"],
  };

  for (const [label, ids] of Object.entries(expected)) {
    const body = groups.find((match) => match[1].trim() === label)[2];
    for (const id of ids) {
      assert.ok(body.includes(`id="${id}"`), `${label} 组里应有 ${id}`);
    }
  }
});

test("菜单收纳了全部次级功能", () => {
  for (const id of ["btn-sample", "btn-export", "btn-dup", "btn-content", "btn-rules", "btn-replay", "btn-ai", "btn-help"]) {
    assert.ok(HTML.includes(`id="${id}"`), `菜单里应有 ${id}`);
  }
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
