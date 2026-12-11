/**
 * 键盘补全：Home / End 跳首尾，面板打开后焦点进入面板。
 */
import assert from "node:assert/strict";

class FakeElement {
  constructor(id) {
    this.id = id;
    this.innerHTML = "";
    this.textContent = "";
    this.value = "";
    this.hidden = false;
    this.handlers = {};
    this.focused = false;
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
  querySelector() {
    return { focus: () => { this.focused = true; } };
  }
  classList = { toggle: () => false, contains: () => false };
  click() {}
}

const elements = new Map();
const getById = (id) => {
  if (!elements.has(id)) elements.set(id, new FakeElement(id));
  return elements.get(id);
};

const documentHandlers = {};
globalThis.document = {
  getElementById: getById,
  addEventListener(type, fn) {
    (documentHandlers[type] ??= []).push(fn);
  },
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

const key = (k, target = { tagName: "BODY" }) => {
  documentHandlers.keydown[0]({ key: k, target, preventDefault() {} });
};

test("Home 跳到第一条，End 跳到最后一条", () => {
  // 示例数据有 14 条，先用下箭头走两步
  key("ArrowDown");
  key("ArrowDown");

  key("Home");
  const homeActive = getById("list").innerHTML.match(/class="file-row is-active"[^>]*data-id="([^"]+)"/);
  assert.ok(homeActive, "应按 Home 选中第一条");

  key("End");
  const endActive = getById("list").innerHTML.match(/class="file-row is-active"[^>]*data-id="([^"]+)"/);
  assert.ok(endActive, "应按 End 选中最后一条");
  assert.notEqual(homeActive[1], endActive[1], "首尾应是不同条目");
});

test("在输入框里按 Home/End 不劫持光标", () => {
  const before = getById("list").innerHTML;
  key("Home", { tagName: "INPUT" });
  assert.equal(getById("list").innerHTML, before, "输入框内不该改变选中项");
});

test("打开规则面板后焦点进入面板", () => {
  getById("rules").hidden = true;
  getById("btn-rules").handlers.click[0]();
  assert.equal(getById("rules").focused, true, "焦点应进入面板");
});

test("打开智能解析面板后焦点进入面板", () => {
  getById("ai").hidden = true;
  getById("btn-ai").handlers.click[0]();
  assert.equal(getById("ai").focused, true);
});

test("打开帮助面板后焦点进入面板", () => {
  getById("help").hidden = true;
  getById("btn-help").handlers.click[0]();
  assert.equal(getById("help").focused, true);
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
