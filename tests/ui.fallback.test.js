/**
 * 目录选择器失败时的退路：<input webkitdirectory> 不该跟着一起死。
 *
 * 王叔那边报的是 File System Access 的底层错误
 * （An attempt was made to write to a file or directory…），
 * 属于「目录选择器这条通道不可用」，必须能换一条通道继续。
 */

class FakeElement {
  constructor(id) {
    this.id = id;
    this.innerHTML = "";
    this.textContent = "";
    this.value = "";
    this.hidden = id !== "help" && id !== "rules" && id !== "ai";
    this.handlers = {};
    this.clicked = false;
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
  click() {
    this.clicked = true;
  }
}

const elements = new Map();
const getById = (id) => {
  if (!elements.has(id)) elements.set(id, new FakeElement(id));
  return elements.get(id);
};

globalThis.document = {
  getElementById: getById,
  addEventListener() {},
  createElement: (tag) => new FakeElement(tag),
  body: { classList: { toggle() {} } },
};

const PICKER_ERROR = "An attempt was made to write to a file or directory which could not be modified due to the state of the underlying filesystem.";
globalThis.window = {
  async showDirectoryPicker() {
    throw new Error(PICKER_ERROR);
  },
};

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

await import("../src/ui/main.js");

const wait = () => new Promise((resolve) => setTimeout(resolve, 0));

const dirButton = getById("btn-pick-dir");
await dirButton.handlers.click[0]();
await wait();

test("目录选择器报底层文件系统错误时，不把原始英文异常丢给用户", () => {
  const note = getById("note").textContent;
  if (note.includes("An attempt was made to write")) {
    throw new Error(`提示里仍有原始英文异常：${note}`);
  }
});

test("同时露出「改用文件夹选择框」这条退路", () => {
  if (getById("btn-pick-fallback").hidden) throw new Error("退路按钮应可见");
  const note = getById("note").textContent;
  if (!note.includes("文件状态限制")) throw new Error(`提示没说清原因：${note}`);
});

test("点退路按钮会真的去开系统的文件夹选择框", () => {
  getById("btn-pick-fallback").handlers.click[0]();
  if (!getById("dir-input").clicked) throw new Error("没有触发 dir-input");
  if (!getById("btn-pick-fallback").hidden) throw new Error("点过之后按钮应收起");
});

test("退路失败也不该抛错（input 被取消就是静默返回）", () => {
  const change = getById("dir-input").handlers.change?.[0];
  if (!change) throw new Error("dir-input 应绑定 change");
  change({ target: { files: [] } });
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
