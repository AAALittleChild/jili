/**
 * 界面装配测试 —— 用一个极简 DOM 替身，验证「点按钮 → 调内核 → 渲染」这条线真的通。
 *
 * 它不替代真浏览器验收，但能挡住「忘了绑事件」「渲染函数抛错」这类白屏级故障，
 * 而这类故障恰恰是零构建项目最容易漏掉的。
 */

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
  click() {
    this.clicked = true;
  }
}

const elements = new Map();
const getById = (id) => {
  if (!elements.has(id)) elements.set(id, new FakeElement(id));
  return elements.get(id);
};

/** body.classList 的最小替身：只记录类名，够验证「面板模式」开关 */
const bodyClasses = new Set();
const fakeBody = {
  classList: {
    toggle(name, on) {
      if (on) bodyClasses.add(name);
      else bodyClasses.delete(name);
    },
    contains: (name) => bodyClasses.has(name),
  },
};

globalThis.document = {
  getElementById: getById,
  addEventListener() {},
  createElement: (tag) => new FakeElement(tag),
  body: fakeBody,
};
globalThis.window = globalThis.window ?? {};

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

// import 即启动（main.js 在 document 存在时会 boot）
await import("../src/ui/main.js");

test("boot: 首屏渲染出统计与文件清单", () => {
  const stats = getById("stats").innerHTML;
  const list = getById("list").innerHTML;
  if (!stats.includes("扫描文件")) throw new Error("统计区没渲染");
  if (!list.includes("身份证_正面.jpg")) throw new Error("文件清单没渲染");
  if (!list.includes("L4")) throw new Error("等级徽标没渲染");
});

test("boot: 页脚显示版本号，方便确认有没有拿到新版", () => {
  const version = getById("version").textContent;
  if (!/^v\d{4}\.\d{2}\.\d{2}-\d+$/.test(version)) throw new Error(`版本号异常：${version}`);
});

test("检索：点击检索按钮后，结果区换成命中卡片", () => {
  getById("q").value = "工资流水";
  const handler = getById("btn-search").handlers.click?.[0];
  if (!handler) throw new Error("检索按钮没绑事件");
  handler();
  const list = getById("list").innerHTML;
  if (!list.includes("检索结果")) throw new Error("没有切到结果视图");
  if (!list.includes("工商银行_工资流水.pdf")) throw new Error("没有命中预期文件");
});

test("检索：无命中时给出改写建议而不是空白", () => {
  getById("q").value = "紫色大象";
  getById("btn-search").handlers.click[0]();
  const list = getById("list").innerHTML;
  if (!list.includes("没有命中")) throw new Error("缺少空结果提示");
});

test("加载示例：清空查询并恢复文件清单", () => {
  getById("q").value = "随便";
  getById("btn-search").handlers.click[0]();
  getById("btn-sample").handlers.click[0]();
  const list = getById("list").innerHTML;
  if (!list.includes("文件清单")) throw new Error("没有回到文件清单");
  if (getById("q").value !== "") throw new Error("查询框没清空");
});

test("导出报告：生成下载链接且不抛错", () => {
  const blobCalls = [];
  globalThis.Blob = class {
    constructor(parts) {
      blobCalls.push(parts.join(""));
    }
  };
  globalThis.URL.createObjectURL = () => "blob:mock";
  globalThis.URL.revokeObjectURL = () => {};
  getById("btn-export").handlers.click[0]();
  if (blobCalls.length !== 1) throw new Error("没有生成报告内容");
  if (!blobCalls[0].includes("迹理")) throw new Error("报告内容不含产品名");
});

test("面板模式：打开「怎么用 / 规则 / 智能解析」时隐藏扫描结果区，关掉恢复", () => {
  // 真实页面里这三个面板初始都是 hidden，假 DOM 默认 false，这里先对齐
  for (const id of ["help", "rules", "ai"]) getById(id).hidden = true;
  if (bodyClasses.has("panel-mode")) throw new Error("初始不该处于面板模式");

  getById("btn-help").handlers.click[0]();
  if (!bodyClasses.has("panel-mode")) throw new Error("打开帮助面板后应进入面板模式");
  if (getById("help").hidden) throw new Error("帮助面板应是展开状态");

  // 再开一个面板，仍然是面板模式（不是互斥）
  getById("btn-ai").handlers.click[0]();
  if (!bodyClasses.has("panel-mode")) throw new Error("同时开两个面板仍应处于面板模式");

  getById("btn-help").handlers.click[0]();
  if (!bodyClasses.has("panel-mode")) throw new Error("还留着一个面板时不该退出");

  getById("btn-ai").handlers.click[0]();
  if (bodyClasses.has("panel-mode")) throw new Error("面板全关后应恢复扫描结果区");
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
