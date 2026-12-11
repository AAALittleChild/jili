/**
 * 智能解析的界面测试（A 层）。
 *
 * 三条底线必须守住：
 *  1. 默认关闭：不填 Key 就不应该有任何网络请求
 *  2. 开启后只发查询文本：请求体里不能出现文件名或路径
 *  3. 模型挂了要回退本地，检索不能卡住
 */
import assert from "node:assert/strict";

class FakeElement {
  constructor(id) {
    this.id = id;
    this.innerHTML = "";
    this.textContent = "";
    this.value = "";
    this.hidden = false;
    this.checked = false;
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

const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: (key) => store.delete(key),
};

let fetchCalls = [];
let fetchImpl = async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: "{}" } }] }) });
globalThis.fetch = async (url, init) => {
  fetchCalls.push({ url, init });
  return fetchImpl(url, init);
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

const tick = (ms = 80) => new Promise((resolve) => setTimeout(resolve, ms));

function search(query) {
  getById("q").value = query;
  getById("btn-search").handlers.click[0]();
}

async function enableAi() {
  getById("btn-ai").handlers.click[0]();
  getById("ai-base").value = "https://example.test/v1";
  getById("ai-model").value = "test-model";
  getById("ai-key").value = "sk-test";
  getById("ai-enabled").checked = true;
  getById("btn-ai-save").handlers.click[0]();
}

await test("默认关闭：检索不会发起任何网络请求", async () => {
  fetchCalls = [];
  search("发票");
  await tick();
  assert.equal(fetchCalls.length, 0, "未启用时不该发请求");
});

await test("启用后：模型解析出的条件被用上，并显示解析说明", async () => {
  await enableAi();
  fetchCalls = [];
  fetchImpl = async () => ({
    ok: true,
    json: async () => ({ choices: [{ message: { content: '{"year":2025,"keywords":["发票"]}' } }] }),
  });

  search("去年那张发票");
  await tick(150);

  assert.equal(fetchCalls.length, 1, "应调用一次模型");
  const body = JSON.parse(fetchCalls[0].init.body);
  const sent = JSON.stringify(body);
  assert.ok(sent.includes("去年那张发票"), "请求里应包含查询文本");
  assert.ok(!sent.includes("发票_北京"), "不得发送文件名");
  assert.ok(!sent.includes("/storage"), "不得发送路径");

  const assist = getById("assist").innerHTML;
  assert.ok(assist.includes("AI 解析"), `应显示解析说明，实际 ${assist}`);

  const list = getById("list").innerHTML;
  assert.ok(list.includes("发票_北京出差_2025-11.pdf"), "应只命中 2025 年的发票");
});

await test("模型报错时回退本地解析，检索仍然可用", async () => {
  fetchImpl = async () => ({ ok: false, status: 500, json: async () => ({}) });
  search("工资流水");
  await tick(150);

  const assist = getById("assist").innerHTML;
  assert.ok(assist.includes("回退"), `应提示已回退，实际 ${assist}`);

  const list = getById("list").innerHTML;
  assert.ok(list.includes("工商银行_工资流水.pdf"), "本地解析仍应命中");
});

await test("模型返回垃圾内容时同样回退，而不是把乱码当条件", async () => {
  fetchImpl = async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: "我觉得是十月的" } }] }) });
  search("护照");
  await tick(150);

  const list = getById("list").innerHTML;
  assert.ok(list.includes("护照_信息页.jpg"), "应回退到本地解析并命中护照");
});

await test("关闭后恢复纯本地", async () => {
  getById("btn-ai").handlers.click[0]();
  getById("ai-enabled").checked = false;
  getById("btn-ai-save").handlers.click[0]();

  fetchCalls = [];
  search("录音");
  await tick(120);
  assert.equal(fetchCalls.length, 0, "关闭后不应再请求");
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
