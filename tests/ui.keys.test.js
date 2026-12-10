/**
 * 键盘操作的界面测试：/ 聚焦、↑↓ 选择、Enter 看证据、Esc 取消。
 *
 * 用假 DOM + 假事件真的按一次键——这类功能最常见的 bug 是「键绑了但没生效」。
 */
import assert from "node:assert/strict";

class FakeElement {
  constructor(id) {
    this.id = id;
    this.innerHTML = "";
    this.textContent = "";
    this.value = "";
    this.hidden = false;
    this.focused = false;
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
  focus() {
    this.focused = true;
  }
  blur() {
    this.focused = false;
  }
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
globalThis.window = globalThis.window ?? {};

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

/** 在 document 上按一次键 */
function press(key, { tagName = "BODY" } = {}) {
  let prevented = false;
  const event = {
    key,
    target: { tagName, blur() {} },
    preventDefault() {
      prevented = true;
    },
  };
  for (const handler of documentHandlers.keydown ?? []) handler(event);
  return { prevented };
}

test("按 / 聚焦搜索框", () => {
  const { prevented } = press("/");
  assert.ok(getById("q").focused, "搜索框应获得焦点");
  assert.ok(prevented, "应阻止默认行为（否则会在页面里打出斜杠）");
});

test("↑↓ 在文件清单里移动选中项", () => {
  press("ArrowDown");
  let rows = getById("list").innerHTML.split("<li").slice(1);
  assert.ok(rows[0].includes("is-active"), "第一次按下应选中第一行");

  press("ArrowDown");
  rows = getById("list").innerHTML.split("<li").slice(1);
  assert.ok(rows[1].includes("is-active"), "第二次按下应移到第二行");
  assert.ok(!rows[0].includes("is-active"), "第一行应取消高亮");
});

test("↑ 从第一行回到最后一行（环绕）", () => {
  press("Escape");
  press("ArrowUp");
  const rows = getById("list").innerHTML.split("<li").slice(1);
  assert.ok(rows[rows.length - 1].includes("is-active"), "应落到最后一行");
});

test("Enter 把选中项展开到证据面板", () => {
  press("Escape");
  press("ArrowDown");
  press("Enter");
  const evidence = getById("evidence").innerHTML;
  assert.ok(evidence.includes("判定证据"), "证据面板应有内容");
  assert.ok(evidence.includes("敏感等级"), `应显示等级依据，实际 ${evidence.slice(0, 120)}`);
});

test("Esc 清除选中态", () => {
  press("Escape");
  assert.ok(!getById("list").innerHTML.includes("is-active"), "不应再有高亮");
});

test("在输入框里打字时，/ 和 Enter 不被劫持", () => {
  getById("q").focused = false;
  press("Enter", { tagName: "INPUT" });
  assert.ok(!getById("q").focused, "输入框里的 Enter 不应被当成「打开证据」");

  press("ArrowDown", { tagName: "INPUT" });
  assert.ok(getById("list").innerHTML.includes("is-active"), "但 ↑↓ 应该仍然可用");
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
