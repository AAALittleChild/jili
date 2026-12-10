/**
 * 集成测试：持久化在「真实启动流程」里的表现。
 *
 * 前面的 persist.test.js 测纯逻辑、persist.idb.test.js 测 IDB 读写；
 * 这里测的是把两者接进界面之后 —— 打开页面能不能恢复上次扫描、
 * 再扫一次会不会算增量、算完有没有落盘。
 *
 * 用一个极简 DOM 替身 + 假 IndexedDB，不需要浏览器。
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

function createFakeIndexedDB() {
  const data = new Map();
  const store = {
    get(key) {
      const request = {};
      queueMicrotask(() => {
        request.result = data.get(key);
        request.onsuccess?.();
      });
      return request;
    },
    put(value, key) {
      const request = {};
      queueMicrotask(() => {
        data.set(key, value);
        request.onsuccess?.();
      });
      return request;
    },
  };
  const db = {
    objectStoreNames: { contains: () => true },
    createObjectStore: () => store,
    transaction: () => ({ objectStore: () => store }),
    close() {},
  };
  return {
    open() {
      const request = {};
      queueMicrotask(() => {
        request.result = db;
        request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request;
    },
  };
}

globalThis.indexedDB = createFakeIndexedDB();

const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));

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

// —— 先往「本地存储」里塞一份上次的扫描结果，再启动应用 ——
const persist = await import("../src/ui/persist.js");
const previousScan = [
  {
    id: "/d/购房合同.pdf",
    name: "购房合同.pdf",
    path: "/d/购房合同.pdf",
    location: "Documents",
    type: "pdf",
    mime: "application/pdf",
    sizeKB: 900,
    modifiedAt: "2026-05-01 10:00",
  },
];
await persist.saveSnapshot(
  persist.toSnapshot(previousScan, { source: "本地目录 · 上次扫的", scannedAt: Date.now() - 3 * 60000 }),
);

await import("../src/ui/main.js");
await tick();

await test("启动时恢复上次扫描，而不是回到示例数据", async () => {
  const note = getById("note").textContent;
  assert.ok(note.includes("已恢复上次扫描"), `提示文案实际是：${note}`);
  assert.ok(getById("list").innerHTML.includes("购房合同.pdf"), "文件清单应是上次扫描的结果");
  assert.ok(getById("source-pill").textContent.includes("上次扫的"), "来源标签应反映恢复的数据源");
});

await test("再次扫描：提示新增与移除的数量", async () => {
  const input = getById("dir-input");
  input.files = [
    {
      name: "发票.pdf",
      size: 4096,
      lastModified: Date.now(),
      type: "application/pdf",
      webkitRelativePath: "下载/发票.pdf",
    },
  ];
  const handler = input.handlers.change?.[0];
  assert.ok(handler, "目录输入没有绑定 change 事件");
  handler({ target: input });
  await tick();

  const note = getById("note").textContent;
  assert.ok(note.includes("新增 1"), `应提示新增 1，实际：${note}`);
  assert.ok(note.includes("移除 1"), `应提示移除 1，实际：${note}`);
});

await test("扫描结果已落盘：重新读快照拿到的是新文件", async () => {
  const back = await persist.loadSnapshot();
  assert.ok(back, "快照应存在");
  assert.equal(back.files.length, 1);
  assert.equal(back.files[0].name, "发票.pdf");
  assert.ok(back.source.includes("浏览器目录选择"), `来源应为新扫描，实际 ${back.source}`);
});

await test("新结果进入检索：搜「发票」能命中刚扫到的文件", async () => {
  getById("q").value = "发票";
  getById("btn-search").handlers.click[0]();
  const list = getById("list").innerHTML;
  assert.ok(list.includes("发票.pdf"), "检索应命中新扫描的文件");
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
