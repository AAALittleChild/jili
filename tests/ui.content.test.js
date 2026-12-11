/**
 * 正文索引的界面测试：示例数据下如实拒绝；有真实文件时抽完能搜正文。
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

const tick = (ms = 120) => new Promise((resolve) => setTimeout(resolve, ms));

function textFile(relativePath, content) {
  const bytes = new TextEncoder().encode(content);
  return {
    name: relativePath.split("/").pop(),
    size: bytes.byteLength,
    lastModified: Date.now(),
    type: "text/plain",
    webkitRelativePath: relativePath,
    arrayBuffer: async () => bytes.buffer,
  };
}

await test("示例数据下点「抽正文」：如实说需要真实文件", async () => {
  getById("btn-content").handlers.click[0]();
  await tick(30);
  const note = getById("note").textContent;
  assert.ok(note.includes("请先"), `应给出诚实提示，实际 ${note}`);
});

await test("选入真实 txt 后，能从正文里搜到（文件名不含该词）", async () => {
  const input = getById("dir-input");
  input.files = [
    textFile("笔记/差旅记录.txt", "上海酒店 住宿费 1288 元"),
    textFile("笔记/杂项.txt", "今天天气不错"),
  ];
  input.handlers.change[0]({ target: input });
  await tick();

  getById("btn-content").handlers.click[0]();
  await tick();

  const note = getById("note").textContent;
  assert.ok(note.includes("已抽取"), `应报告抽取结果，实际 ${note}`);

  getById("q").value = "酒店";
  getById("btn-search").handlers.click[0]();
  await tick(30);

  const list = getById("list").innerHTML;
  assert.ok(list.includes("差旅记录.txt"), `应命中正文，实际 ${list.slice(0, 200)}`);
  assert.ok(list.includes("正文"), "理由里应标明正文命中");
});

await test("没抽正文时，同样的查询搜不到（证明不是碰巧）", async () => {
  getById("btn-sample").handlers.click[0]();
  await tick(30);
  getById("q").value = "酒店";
  getById("btn-search").handlers.click[0]();
  await tick(30);

  const list = getById("list").innerHTML;
  assert.ok(!list.includes("差旅记录.txt"), "示例数据没有正文，不该命中");
});

await test("分批处理：450 个文件全部抽完，不再只处理前 300 个", async () => {
  const input = getById("dir-input");
  input.files = Array.from({ length: 450 }, (_, i) => textFile(`批量/f${i}.txt`, `内容${i} 上海酒店`));
  input.handlers.change[0]({ target: input });
  await tick();

  getById("btn-content").handlers.click[0]();
  await tick(400);

  const note = getById("note").textContent;
  assert.ok(note.includes("已抽取 450"), `应抽完 450 个，实际 ${note}`);
  assert.ok(!note.includes("未处理"), `不该再有未处理，实际 ${note}`);
});

await test("超过单次上限时如实报告剩余数量", async () => {
  const input = getById("dir-input");
  input.files = Array.from({ length: 1600 }, (_, i) => textFile(`超量/f${i}.txt`, `内容${i}`));
  input.handlers.change[0]({ target: input });
  await tick();

  getById("btn-content").handlers.click[0]();
  await tick(1200);

  const note = getById("note").textContent;
  assert.ok(note.includes("已抽取 1500"), `应处理到上限 1500，实际 ${note}`);
  assert.ok(note.includes("100 个未处理"), `应报告剩余 100，实际 ${note}`);
});

await test("再点一次「抽正文」会接着抽剩下的（断点续抽）", async () => {
  // 上一条用例已经处理了 1500 个，剩下 100 个
  getById("btn-content").handlers.click[0]();
  await tick(800);

  const note = getById("note").textContent;
  assert.ok(note.includes("已抽取 1600"), `应累计到 1600，实际 ${note}`);
  assert.ok(!note.includes("未处理"), `不该再有剩余，实际 ${note}`);
  assert.ok(note.includes("本次新增 100"), `这一次应只新增 100 个，实际 ${note}`);
});

await test("全部处理过之后再点，如实说明而不是重头再读", async () => {
  getById("btn-content").handlers.click[0]();
  await tick(80);

  const note = getById("note").textContent;
  assert.ok(note.includes("都已处理过"), `应说明无需重复处理，实际 ${note}`);
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
