/**
 * 词表索引落盘：写入 → 重开读取 → 清空后为空。
 *
 * 用手写的最小假 IndexedDB，不引第三方库（项目零依赖）。
 * 这里验的是"承诺能不能被外部验证"：清空之后必须真的一条不剩。
 */
import assert from "node:assert/strict";

function createFakeIndexedDB() {
  const data = new Map();

  const makeStore = () => ({
    put(record) {
      data.set(record.id, record);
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
  });

  const store = makeStore();
  const db = {
    objectStoreNames: { contains: () => true },
    createObjectStore: () => store,
    transaction() {
      const tx = { objectStore: () => store, oncomplete: null, onerror: null };
      queueMicrotask(() => queueMicrotask(() => tx.oncomplete?.()));
      return tx;
    },
    close() {},
  };

  globalThis.indexedDB = {
    open() {
      const request = {};
      queueMicrotask(() => {
        request.result = db;
        request.onsuccess?.();
      });
      return request;
    },
  };
  return { data };
}

const { data } = createFakeIndexedDB();

const { writeTokensForFiles, loadIndexRecords, clearIndexRecords, INDEX_DB_NAME } = await import("../src/ui/indexDb.js");

const files = [
  { id: "/a.jpg", name: "a.jpg", sizeKB: 100, modifiedAt: "2026-01-01 10:00" },
  { id: "/b.pdf", name: "b.pdf", sizeKB: 200, modifiedAt: "2026-01-02 10:00" },
  { id: "/c.jpg", name: "c.jpg", sizeKB: 300, modifiedAt: "2026-01-03 10:00" },
];
const tokens = new Map([
  ["/a.jpg", ["身份证", "签发机关"]],
  ["/b.pdf", ["保密协议", "竞业限制"]],
  // c 没有词 → 不该写空记录
]);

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
const wait = () => new Promise((resolve) => setTimeout(resolve, 0));

const write = await writeTokensForFiles(files, tokens);
await wait();
const readBack = await loadIndexRecords();

test("库名独立于扫描快照，避免互相覆盖", () => {
  assert.equal(INDEX_DB_NAME, "jiili-index");
});

test("只写有词的文件，空词文件不占位", () => {
  assert.equal(write.ok, true);
  assert.equal(write.written, 2);
  assert.equal(data.has("/c.jpg"), false);
});

test("重开读取能拿回词表（等于杀掉 App 再打开）", () => {
  assert.equal(readBack.length, 2);
  const a = readBack.find((record) => record.id === "/a.jpg");
  assert.deepEqual(a.tokens, ["身份证", "签发机关"]);
});

const cleared = await clearIndexRecords();
const afterClear = await loadIndexRecords();

test("清空之后必须一条不剩（隐私承诺可验证）", () => {
  assert.equal(cleared, true);
  assert.deepEqual(afterClear, []);
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
