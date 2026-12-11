/**
 * 移动端适配测试。
 *
 * 手机浏览器有两个与桌面不同的事实：
 *  1. 没有 showDirectoryPicker
 *  2. 不认 webkitdirectory（所以「选文件夹」在手机上是空转）
 * 这里验证：入口文案改成实话、输入框退化成多选、窄屏「更多」能开合。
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
    this.attributes = new Map();
    this.classList = {
      set: new Set(),
      toggle: (name) => {
        const set = this.classList.set;
        if (set.has(name)) {
          set.delete(name);
          return false;
        }
        set.add(name);
        return true;
      },
      contains: (name) => this.classList.set.has(name),
    };
  }
  addEventListener(type, fn) {
    (this.handlers[type] ??= []).push(fn);
  }
  insertAdjacentHTML(_position, html) {
    this.innerHTML += html;
  }
  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }
  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }
  removeAttribute(name) {
    this.attributes.delete(name);
  }
  hasAttribute(name) {
    return this.attributes.has(name);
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
// 关键场景：Android Chrome 会「声称」支持 showDirectoryPicker，但实际调不通
let showDirectoryPickerCalls = 0;
globalThis.window = {
  showDirectoryPicker: async () => {
    showDirectoryPickerCalls += 1;
    throw new Error("真实的 Android Chrome 到这里会失败");
  },
};

// 模拟 Android Chrome：有 navigator.userAgent，没有 showDirectoryPicker
Object.defineProperty(globalThis, "navigator", {
  value: { userAgent: "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36" },
  configurable: true,
  writable: true,
});
getById("dir-input").setAttribute("webkitdirectory", "");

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

test("主按钮文案说明是「多选文件」", () => {
  const label = getById("btn-pick").textContent;
  assert.ok(label.includes("文件"), `文案应说明是选文件，实际「${label}」`);
  assert.ok(!label.includes("目录"), "主入口不该再写「目录」");
});

test("主入口是多选文件：点它触发 file-input，不碰 showDirectoryPicker", () => {
  const fileInput = getById("file-input");
  let clicked = false;
  fileInput.click = () => {
    clicked = true;
  };

  getById("btn-pick").handlers.click[0]();
  assert.equal(clicked, true, "应触发多选文件输入框");
  assert.equal(showDirectoryPickerCalls, 0, "即使浏览器声称支持，也不该走目录选择");
});

test("手机上「选文件夹」入口被隐藏（避免点了没反应）", () => {
  assert.equal(getById("btn-pick-dir").hidden, true, "手机上不该露出选文件夹");
});

test("「更多」面板默认可开合", () => {
  const panel = getById("more-panel");
  const more = getById("btn-more");

  assert.equal(panel.classList.contains("is-open"), false, "默认收起");

  more.handlers.click[0]();
  assert.equal(panel.classList.contains("is-open"), true, "点一下应展开");
  assert.equal(more.getAttribute("aria-expanded"), "true", "应更新 aria-expanded");

  more.handlers.click[0]();
  assert.equal(panel.classList.contains("is-open"), false, "再点应收起");
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
