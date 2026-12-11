/**
 * 自定义规则的界面测试：打开面板、保存、报错、清空。
 *
 * 重点是「脏规则不能被应用」——写错一行就整份作废会让用户很烦，
 * 所以只跳过错误行、其余照常生效，并把错误指出来。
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

const tick = (ms = 80) => new Promise((resolve) => setTimeout(resolve, ms));

function scanOne(name) {
  const input = getById("dir-input");
  input.files = [
    {
      name,
      size: 4096,
      lastModified: Date.now(),
      type: "application/pdf",
      webkitRelativePath: `学习/${name}`,
    },
  ];
  input.handlers.change[0]({ target: input });
}

await test("点「规则」打开面板，再点收起", () => {
  // HTML 里面板带 hidden 属性，这里复现初始状态
  getById("rules").hidden = true;

  getById("btn-rules").handlers.click[0]();
  assert.equal(getById("rules").hidden, false, "应打开面板");

  getById("btn-rules").handlers.click[0]();
  assert.equal(getById("rules").hidden, true, "再点应收起");
});

await test("非法规则不会被应用，并在面板里指出问题行", () => {
  scanOne("门禁卡_补办单.pdf");
  getById("btn-rules").handlers.click[0]();
  getById("rules-text").value = "L9 乱写";
  getById("btn-rules-save").handlers.click[0]();

  assert.equal(getById("rules-errors").hidden, false, "应显示错误");
  assert.ok(getById("rules-errors").textContent.includes("L9"), "错误应指出问题");
  assert.ok(getById("list").innerHTML.includes("L1"), "未应用规则前仍是 L1");
});

await test("合法规则立即生效：文件从 L1 变成 L4", () => {
  getById("rules-text").value = "L4 门禁卡";
  getById("btn-rules-save").handlers.click[0]();

  assert.equal(getById("rules-errors").hidden, true, "不应再有错误");
  const list = getById("list").innerHTML;
  assert.ok(list.includes("L4"), `应升级为 L4，实际 ${list.slice(0, 200)}`);
});

await test("清空规则后恢复内建判定", () => {
  getById("btn-rules-clear").handlers.click[0]();
  const list = getById("list").innerHTML;
  assert.ok(list.includes("L1"), "应回到 L1");
  assert.ok(!list.includes("L4"), "不应残留 L4");
});

await test("保存的规则会写进本地存储，重开面板能读回", () => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  };

  getById("rules-text").value = "L3 报销单";
  getById("btn-rules-save").handlers.click[0]();
  assert.ok(store.get("jiili-rules").includes("报销单"), "应写入本地存储");

  getById("btn-rules").handlers.click[0](); // 收起
  getById("btn-rules").handlers.click[0](); // 再打开
  assert.ok(getById("rules-text").value.includes("报销单"), "面板应读回已保存的规则");
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
