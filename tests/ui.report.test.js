/**
 * 导出报告的端到端测试：选中文档后导出，报告里应带上相似文件与时间分布。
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
  getAttribute(name) {
    return this.dataset?.[name] ?? null;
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

const documentHandlers = {};
globalThis.document = {
  getElementById: getById,
  addEventListener(type, fn) {
    (documentHandlers[type] ??= []).push(fn);
  },
  createElement: () => new FakeElement("created"),
};
globalThis.window = {};

let captured = null;
globalThis.URL = {
  createObjectURL: (blob) => {
    captured = blob;
    return "blob:test";
  },
  revokeObjectURL() {},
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

const tick = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));

await test("选中文档后导出：报告包含时间分布与相似文件", async () => {
  await tick();
  const list = getById("list");
  const entry = list.innerHTML.match(/data-id="([^"]+)"/);
  assert.ok(entry, "示例数据应渲染出文件行");

  // 模拟点击某一行（走 document 的事件委托）
  const clickHandler = documentHandlers.click[0];
  assert.ok(clickHandler, "应有点击委托");
  clickHandler({
    target: { closest: (selector) => (selector === "[data-id]" ? { getAttribute: () => entry[1] } : null) },
  });
  await tick();

  getById("btn-export").handlers.click[0]();
  await tick();

  assert.ok(captured, "应生成报告 Blob");
  const text = await captured.text();

  assert.ok(text.includes("时间分布"), "报告应包含时间分布");
  assert.ok(text.includes("相似文件"), "报告应包含相似文件");
  assert.ok(text.includes("判定理由"), "报告应包含检索结果表");
});

await test("没跑过重复检测时，报告如实写「未检测」", async () => {
  getById("btn-export").handlers.click[0]();
  await tick();

  const text = await captured.text();
  assert.ok(text.includes("本次未检测"), `应说明重复检测未进行，实际片段 ${text.slice(0, 200)}`);
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
