/**
 * 服务商预设的界面测试：列表能出、能搜、点了能填表。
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
  setAttribute() {}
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

const providersHtml = () => getById("ai-providers").innerHTML;

test("打开面板就有厂商列表，包含常见服务商", () => {
  getById("ai").hidden = true;
  getById("btn-ai").handlers.click[0]();

  const html = providersHtml();
  assert.ok(html.includes("DeepSeek"), "应包含 DeepSeek");
  assert.ok(html.includes("通义千问"), "应包含通义千问");
  assert.ok(html.includes("data-provider="), "应可点击");
});

test("搜索「千问」只留下通义千问", () => {
  const search = getById("ai-search");
  search.value = "千问";
  search.handlers.input[0]({ target: search });

  const html = providersHtml();
  assert.ok(html.includes("通义千问"), "应保留通义千问");
  assert.ok(!html.includes("DeepSeek"), "不该再出现 DeepSeek");
});

test("点击某个厂商，把地址与模型填进表单", () => {
  const search = getById("ai-search");
  search.value = "";
  search.handlers.input[0]({ target: search });

  const box = getById("ai-providers");
  box.handlers.click[0]({
    target: {
      closest: (selector) => (selector === "[data-provider]" ? { getAttribute: () => "deepseek" } : null),
    },
  });

  assert.equal(getById("ai-base").value, "https://api.deepseek.com/v1", "地址应被填入");
  assert.equal(getById("ai-model").value, "deepseek-chat", "模型名应被填入");
  assert.ok(getById("ai-status").textContent.includes("已填入"), "应提示已填入");
  assert.ok(providersHtml().includes("is-picked"), "应高亮当前厂商");
});

test("搜不到厂商时给出可行动提示，而不是空白", () => {
  const search = getById("ai-search");
  search.value = "不存在的厂商";
  search.handlers.input[0]({ target: search });

  const html = providersHtml();
  assert.ok(html.includes("没有匹配"), `应说明没有匹配，实际 ${html.slice(0, 120)}`);
  assert.ok(html.includes("手填"), "应提示可以手填");
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
