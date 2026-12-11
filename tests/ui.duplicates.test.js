/**
 * 重复文件检测的界面测试。
 *
 * 两个关键行为：
 *  1. 示例数据（没有真实文件）时，必须诚实提示而不是假装检查过
 *  2. 有真实文件时，点一下能真的分组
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

const tick = (ms = 150) => new Promise((resolve) => setTimeout(resolve, ms));

/** 造一个可哈希的假文件；带 slice 的会走「分块流式」那条路 */
function fakeFile(relativePath, content, { withSlice = false } = {}) {
  const bytes = new TextEncoder().encode(content);
  const file = {
    name: relativePath.split("/").pop(),
    size: bytes.byteLength,
    lastModified: Date.now(),
    type: "application/pdf",
    webkitRelativePath: relativePath,
    arrayBuffer: async () => bytes.buffer,
  };

  if (withSlice) {
    file.slice = (start, end) => {
      const chunk = bytes.slice(start, end);
      return { arrayBuffer: async () => chunk.buffer };
    };
  }

  return file;
}

await test("示例数据下点「查重复」：如实说明需要真实文件，不编造结果", () => {
  getById("btn-dup").handlers.click[0]();
  const note = getById("note").textContent;
  assert.ok(note.includes("请先") || note.includes("示例数据"), `应给出诚实提示，实际 ${note}`);
  assert.equal(getById("duplicates").innerHTML, "", "不应渲染任何伪造的重复结果");
});

await test("选入真实文件后：相同内容被分为一组", async () => {
  const input = getById("dir-input");
  // 重复检测有 64KB 阈值（太小的文件比哈希没意义），所以假文件要够大
  const same = "x".repeat(70000);
  const other = "y".repeat(70000);
  input.files = [
    fakeFile("备份/身份证.jpg", same),
    fakeFile("相册/身份证.jpg", same),
    fakeFile("下载/合同.pdf", other),
  ];
  input.handlers.change[0]({ target: input });
  await tick();

  getById("btn-dup").handlers.click[0]();
  await tick();

  const html = getById("duplicates").innerHTML;
  assert.ok(html.includes("重复"), "应有结果面板");
  assert.ok(html.includes("身份证.jpg"), `应列出重复文件，实际 ${html.slice(0, 200)}`);
  assert.ok(html.includes("备份") && html.includes("相册"), "应显示两份的来源目录");
  assert.ok(!html.includes("合同.pdf"), "内容不同的文件不该出现在重复组里");
});

await test("没有重复时给出明确结论", async () => {
  const input = getById("dir-input");
  input.files = [fakeFile("a/x.pdf", "aaa"), fakeFile("b/y.pdf", "bbb")];
  input.handlers.change[0]({ target: input });
  await tick();

  getById("btn-dup").handlers.click[0]();
  await tick();

  const html = getById("duplicates").innerHTML;
  assert.ok(html.includes("没有发现重复"), `实际 ${html.slice(0, 160)}`);
});

await test("大文件走分块哈希：跨多个块也能认出相同内容", async () => {
  // 5MB = 默认 4MB 块大小下的 2 块，专门覆盖块边界
  const big = "x".repeat(5 * 1024 * 1024);
  const input = getById("dir-input");
  input.files = [
    fakeFile("大/a.bin", big, { withSlice: true }),
    fakeFile("大/b.bin", big, { withSlice: true }),
    fakeFile("大/c.bin", "y".repeat(5 * 1024 * 1024), { withSlice: true }),
  ];
  input.handlers.change[0]({ target: input });
  await tick(200);

  getById("btn-dup").handlers.click[0]();
  await tick(500);

  const html = getById("duplicates").innerHTML;
  assert.ok(html.includes("a.bin") && html.includes("b.bin"), `应识别出这一组，实际 ${html.slice(0, 200)}`);
  assert.ok(!html.includes("c.bin"), "内容不同的不该被合并");
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
