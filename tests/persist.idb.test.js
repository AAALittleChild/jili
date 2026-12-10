/**
 * IndexedDB 读写路径测试。
 *
 * 纯逻辑（diffScans 等）已在 persist.test.js 里测过；这里补的是真正碰
 * indexedDB 的那两段 —— 否则「索引持久化」这个功能等于没验过。
 *
 * 不引入第三方库：手写一个满足 get/put/open 的最小假 IDB。
 */
import assert from "node:assert/strict";
import { toSnapshot, loadSnapshot, saveSnapshot } from "../src/ui/persist.js";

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
    __data: data,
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

const sample = [
  {
    id: "/d/发票.pdf",
    name: "发票.pdf",
    path: "/d/发票.pdf",
    location: "Download",
    type: "pdf",
    mime: "application/pdf",
    sizeKB: 720,
    modifiedAt: "2026-06-28 09:50",
  },
];

// 场景一：没有 indexedDB（Node / 老浏览器）时必须静默降级
await test("无 indexedDB 时：读返回 null、写返回 false，都不抛错", async () => {
  assert.equal(typeof globalThis.indexedDB, "undefined");
  assert.equal(await loadSnapshot(), null);
  assert.equal(await saveSnapshot(toSnapshot(sample, { source: "x" })), false);
});

// 场景二：有 indexedDB 时，写进去能原样读回来
globalThis.indexedDB = createFakeIndexedDB();

await test("保存后能读回同一份快照", async () => {
  const snapshot = toSnapshot(sample, { source: "本地目录 · 测试", scannedAt: 1765000000000 });
  assert.equal(await saveSnapshot(snapshot), true);

  const back = await loadSnapshot();
  assert.ok(back, "应能读回");
  assert.equal(back.source, "本地目录 · 测试");
  assert.equal(back.scannedAt, 1765000000000);
  assert.equal(back.files.length, 1);
  assert.equal(back.files[0].name, "发票.pdf");
});

await test("覆盖保存：第二次保存替换第一次，不会叠加", async () => {
  await saveSnapshot(toSnapshot(sample, { source: "第一次", scannedAt: 1 }));
  await saveSnapshot(toSnapshot([], { source: "第二次", scannedAt: 2 }));
  const back = await loadSnapshot();
  assert.equal(back.source, "第二次");
  assert.equal(back.files.length, 0);
});

await test("存进去的是坏数据时，读回 null 而不是崩溃", async () => {
  await saveSnapshot({ version: 999, source: "坏", scannedAt: 0, files: [] });
  assert.equal(await loadSnapshot(), null);
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
