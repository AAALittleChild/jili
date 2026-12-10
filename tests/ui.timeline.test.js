/**
 * 时间轴的界面测试：点柱子能不能真的筛出来。
 *
 * 时间轴最容易变成"好看但点不动"的装饰，所以这里用假 DOM 真的点一次，
 * 并断言它填入的是一条用户看得懂的查询（而不是偷偷改状态）。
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

const click = (map) => {
  for (const handler of documentHandlers.click ?? []) {
    handler({
      target: {
        closest(selector) {
          const value = map[selector];
          return value === undefined ? null : { getAttribute: () => value };
        },
      },
    });
  }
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

const YEAR = new Date().getFullYear();

test("首屏就渲染出时间轴，且带可点的年月", () => {
  const html = getById("timeline").innerHTML;
  assert.ok(html.includes("时间分布"), "应有标题");
  assert.ok(html.includes(`data-year="${YEAR}"`), "应有年份按钮");
  assert.ok(/data-month="\d{4}-\d{2}"/.test(html), "应有月份柱子");
});

test("点某个月份 → 输入框填入「YYYY年M月」并筛出该月文件", () => {
  click({ "[data-month]": `${YEAR}-06` });

  assert.equal(getById("q").value, `${YEAR}年6月`, "应填入可读查询");
  const list = getById("list").innerHTML;
  assert.ok(list.includes("检索结果"), "应切到结果视图");
  assert.ok(list.includes("发票_上海酒店_2026-06.pdf"), `结果应包含该月文件，实际 ${list.slice(0, 120)}`);
});

test("点某年 → 输入框填入「YYYY年」并筛出该年文件", () => {
  click({ "[data-year]": String(YEAR) });

  assert.equal(getById("q").value, `${YEAR}年`, "应填入年份查询");
  const list = getById("list").innerHTML;
  assert.ok(list.includes("2026-"), "结果应只涉及该年文件");
  assert.ok(!list.includes("2025-11"), "不应混入上一年");
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
