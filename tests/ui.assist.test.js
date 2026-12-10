/**
 * 查询辅助的界面测试：卡片点得动吗？
 *
 * 这一层最容易坏——函数渲染正确、但没人绑定点击，用户看到标签点了没反应。
 * 所以这里用假 DOM + 假事件，真的去"点"一次。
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

const documentHandlers = {};

globalThis.document = {
  getElementById: getById,
  addEventListener(type, fn) {
    (documentHandlers[type] ??= []).push(fn);
  },
  createElement: () => new FakeElement("created"),
};
globalThis.window = globalThis.window ?? {};

/** 造一个"点击目标"：只对指定选择器返回带属性的元素 */
function clickTarget(map) {
  return {
    target: {
      closest(selector) {
        const value = map[selector];
        return value === undefined ? null : { getAttribute: () => value };
      },
    },
  };
}

const click = (map) => {
  for (const handler of documentHandlers.click ?? []) handler(clickTarget(map));
};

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

test("输入错字时给出纠错建议，但不自动替换", () => {
  getById("q").value = "发漂";
  getById("btn-search").handlers.click[0]();

  const assist = getById("assist").innerHTML;
  assert.ok(assist.includes('data-correct="发票"'), `应给出建议，实际 ${assist}`);
  assert.equal(getById("q").value, "发漂", "未点击前不应改写用户输入");
});

test("点击纠错建议后，输入框被替换并重新检索", () => {
  click({ "[data-correct]": "发票" });
  assert.equal(getById("q").value, "发票", "应替换输入框");
  assert.ok(getById("list").innerHTML.includes("发票_"), "应出现检索结果");
});

test("查询带约束时给出可点击的「放宽」标签", () => {
  getById("q").value = "去年的发票";
  getById("btn-search").handlers.click[0]();

  const assist = getById("assist").innerHTML;
  assert.ok(assist.includes('data-relax="year"'), `应给出放宽入口，实际 ${assist}`);
});

test("点击「放宽年份」后，今年那张发票也出现了", () => {
  const before = getById("list").innerHTML;
  assert.ok(!before.includes("上海酒店"), "放宽前不应包含今年的发票");

  click({ "[data-relax]": "year" });

  const after = getById("list").innerHTML;
  assert.ok(after.includes("上海酒店"), `放宽后应包含今年发票，实际 ${after}`);
  assert.equal(getById("q").value, "去年的发票", "放宽不应改写输入框");
});

test("清空查询后辅助区也跟着清空", () => {
  getById("q").value = "";
  getById("btn-search").handlers.click[0]();
  assert.equal(getById("assist").innerHTML, "");
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
