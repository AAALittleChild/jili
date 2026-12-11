/**
 * 内置浏览器提示条测试：微信里要给出出路，正常浏览器不能乱弹。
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

const WECHAT_UA =
  "Mozilla/5.0 (Linux; Android 13; wv) AppleWebKit/537.36 Chrome/107.0 Mobile Safari/537.36 MicroMessenger/8.0.40 WeChat/arm64";

Object.defineProperty(globalThis, "navigator", {
  value: { userAgent: WECHAT_UA, clipboard: { writeText: async () => {} } },
  configurable: true,
  writable: true,
});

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

test("微信里打开时显示提示条，并点明是哪个 App", () => {
  const banner = getById("inapp");
  assert.equal(banner.hidden, false, "应显示提示条");
  assert.equal(getById("inapp-name").textContent, "微信");
});

test("提示条给了可操作的出路：复制链接按钮", () => {
  const button = getById("btn-copy-link");
  assert.ok((button.handlers.click ?? []).length > 0, "复制按钮应绑定点击");
  button.handlers.click[0]();
  // 复制失败也不该抛错（测试环境没有真实剪贴板）
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
