/**
 * 端到端：模拟"杀掉 App 再打开"——只有词表落盘，没有正文。
 * 期望：不点「抽正文」，直接搜内容词就能命中。
 *
 * 这是 N1 的验收点本身（策划书 M2）。只测存储层不够：
 * 必须验证界面恢复流程真的把词表接进检索，否则就是"存了但没用"。
 */
class FakeElement {
  constructor(id) {
    this.id = id;
    this.innerHTML = "";
    this.textContent = "";
    this.value = "";
    this.hidden = id !== "help" && id !== "rules" && id !== "ai";
    this.handlers = {};
  }
  addEventListener(type, fn) {
    (this.handlers[type] ??= []).push(fn);
  }
  insertAdjacentHTML(_p, html) {
    this.innerHTML += html;
  }
  getAttribute() {
    return null;
  }
  setAttribute() {}
  click() {}
  querySelector() {
    return null;
  }
  querySelectorAll() {
    return [];
  }
  focus() {}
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
  body: { classList: { toggle() {} }, scrollHeight: 0 },
};
globalThis.window = { matchMedia: () => ({ matches: false }), addEventListener() {} };

// 两个库：扫描快照 + 词表索引
const dbs = new Map();
dbs.set("jiili", new Map());
dbs.set("jiili-index", new Map());

function makeStore(name) {
  const data = dbs.get(name);
  return {
    put(record, key) {
      data.set(key ?? record.id, record);
    },
    get(key) {
      const request = {};
      queueMicrotask(() => {
        request.result = data.get(key);
        request.onsuccess?.();
      });
      return request;
    },
    getAll() {
      const request = {};
      queueMicrotask(() => {
        request.result = [...data.values()];
        request.onsuccess?.();
      });
      return request;
    },
    clear() {
      data.clear();
    },
  };
}

globalThis.indexedDB = {
  open(name) {
    const request = {};
    queueMicrotask(() => {
      const store = makeStore(name);
      request.result = {
        objectStoreNames: { contains: () => true },
        createObjectStore: () => store,
        transaction() {
          const tx = { objectStore: () => store, oncomplete: null, onerror: null };
          queueMicrotask(() => queueMicrotask(() => tx.oncomplete?.()));
          return tx;
        },
        close() {},
      };
      request.onsuccess?.();
    });
    return request;
  },
};

// 准备：上次扫描的两个文件 + 已落盘的词表（没有正文）
const files = [
  { id: "/sdcard/DCIM/IMG_9.jpg", name: "IMG_9.jpg", path: "/sdcard/DCIM/IMG_9.jpg", location: "DCIM", locationLabel: "相册", type: "image", mime: "", sizeKB: 2400, modifiedAt: "2026-03-12 14:22" },
  { id: "/sdcard/Download/x.pdf", name: "x.pdf", path: "/sdcard/Download/x.pdf", location: "Download", locationLabel: "下载", type: "pdf", mime: "", sizeKB: 300, modifiedAt: "2026-03-11 10:00" },
];
dbs.get("jiili").set("last", { version: 1, source: "本地目录 · DCIM", scannedAt: Date.now(), files });
dbs.get("jiili-index").set("/sdcard/DCIM/IMG_9.jpg", {
  id: "/sdcard/DCIM/IMG_9.jpg",
  name: "IMG_9.jpg",
  sizeKB: 2400,
  modifiedAt: "2026-03-12 14:22",
  kind: "content",
  tokens: ["身份证", "签发机关", "公民身份号码"],
  truncated: false,
  indexedAt: Date.now(),
  version: 1,
});

await import("../src/ui/main.js");
const wait = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms));
await wait(40);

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

test("恢复扫描时读回词表，并在提示里说清楚", () => {
  const note = getById("note").textContent;
  if (!note.includes("词表索引")) throw new Error(`提示没提词表：${note}`);
  if (!note.includes("可直接搜")) throw new Error(`没说能直接搜：${note}`);
});

getById("q").value = "身份证";
getById("btn-search").handlers.click[0]();
await wait(30);

test("不点「抽正文」，直接搜内容词即可命中（M2 的核心承诺）", () => {
  const list = getById("list").innerHTML;
  if (!list.includes("IMG_9.jpg")) throw new Error("没有命中落盘词表里的文件");
  if (list.includes("没有命中")) throw new Error("显示了空结果");
});

test("命中词来自词表，界面能说出依据", () => {
  const evidence = getById("evidence").innerHTML;
  const list = getById("list").innerHTML;
  const combined = `${list}${evidence}`;
  if (!combined.includes("身份证")) throw new Error("看不到命中词「身份证」");
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
