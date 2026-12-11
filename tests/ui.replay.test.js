/**
 * 检索过程面板的界面测试：默认收起，点「过程」才展开。
 */
import assert from "node:assert/strict";

class FakeElement {
  constructor(id) {
    this.id = id;
    this.innerHTML = "";
    this.textContent = "";
    this.value = "";
    this.hidden = false;
    this.files = null;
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

function search(query) {
  getById("q").value = query;
  getById("btn-search").handlers.click[0]();
}

await test("默认不展开检索过程", () => {
  search("去年的发票");
  assert.equal(getById("replay").innerHTML, "", "默认应是空的");
});

await test("点「过程」后展示每一步的候选数", () => {
  getById("btn-replay").handlers.click[0]();
  const html = getById("replay").innerHTML;

  assert.ok(html.includes("检索过程"), "应有标题");
  assert.ok(html.includes("查询解析"), "应展示解析步骤");
  assert.ok(html.includes("属性过滤"), "应展示过滤步骤");
  assert.ok(html.includes("→"), "应展示候选数变化");
});

await test("再点一次收起", () => {
  getById("btn-replay").handlers.click[0]();
  assert.equal(getById("replay").innerHTML, "", "应收起");
});

await test("展开状态下重新检索，面板跟着更新", () => {
  getById("btn-replay").handlers.click[0]();
  search("工资流水");
  const html = getById("replay").innerHTML;
  assert.ok(html.includes("检索过程"), "应仍在展开状态");
  assert.ok(html.includes("工资"), `应反映新查询，实际 ${html.slice(0, 160)}`);
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
