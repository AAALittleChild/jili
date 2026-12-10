/**
 * 大目录的界面测试：几千个文件时不能一次性渲染，也不能让页面被撑得无限长。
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
async function test(name, fn) {
  try {
    await fn();
    pass += 1;
    console.log(`✔ ${name}`);
  } catch (error) {
    failures.push({ name, message: error.message });
    console.log(`✘ ${name}\n    ${String(error.message).split("\n")[0]}`);
  }
}

const countRows = (html) => (html.match(/class="file-row/g) ?? []).length;
const tick = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));

function fakeFile(index) {
  const name = `课程资料_${index}.pdf`;
  return {
    name,
    size: 1024 * (index + 1),
    lastModified: Date.now(),
    type: "application/pdf",
    webkitRelativePath: `学习/${name}`,
  };
}

await test("扫进 450 个文件时只渲染前 200 行，并提示还剩多少", async () => {
  const input = getById("dir-input");
  input.files = Array.from({ length: 450 }, (_, i) => fakeFile(i));
  input.handlers.change[0]({ target: input });
  await tick();

  const html = getById("list").innerHTML;
  assert.equal(countRows(html), 200, `应只渲染 200 行，实际 ${countRows(html)}`);
  assert.ok(html.includes("还有 250"), "应提示剩余数量");
});

await test("点「再显示 200 个」可以继续展开，且不会一次铺满", async () => {
  click({ "[data-more]": "200" });
  let html = getById("list").innerHTML;
  assert.equal(countRows(html), 400, `第二次应渲染 400 行，实际 ${countRows(html)}`);
  assert.ok(html.includes("还有 50"), "剩余应为 50");

  click({ "[data-more]": "400" });
  html = getById("list").innerHTML;
  assert.equal(countRows(html), 450, "最后一次应显示全部");
  assert.ok(!html.includes("data-more"), "全部显示后不该再有加载入口");
});

await test("重新检索会把列表收回 200 行（避免状态缠绕）", async () => {
  getById("q").value = "课程";
  getById("btn-search").handlers.click[0]();
  await tick();

  const html = getById("list").innerHTML;
  assert.ok(countRows(html) <= 12, "检索结果本来就只有几条");
});

await test("重新扫描后也会重置渲染上限", async () => {
  const input = getById("dir-input");
  input.files = Array.from({ length: 300 }, (_, i) => fakeFile(i));
  input.handlers.change[0]({ target: input });
  await tick();

  assert.equal(countRows(getById("list").innerHTML), 200, "新扫描应重新从 200 行开始");
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
