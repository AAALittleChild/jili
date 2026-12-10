/**
 * 持久化与增量更新测试。
 *
 * 这一层的价值只有一个：**别让用户每次打开都从零扫描**。
 * 所以测试盯两件事——快照往返不丢数据、增量差异算得准。
 */
import assert from "node:assert/strict";
import {
  fileSignature,
  diffScans,
  toSnapshot,
  fromSnapshot,
  SNAPSHOT_VERSION,
} from "../src/ui/persist.js";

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

const file = (path, sizeKB, modifiedAt) => ({
  id: path,
  name: path.split("/").pop(),
  path,
  location: "Documents",
  type: "pdf",
  mime: "application/pdf",
  sizeKB,
  modifiedAt,
});

test("fileSignature: 路径相同但大小或时间不同，签名不同", () => {
  const a = file("/d/a.pdf", 100, "2026-01-01 10:00");
  const b = { ...a, sizeKB: 101 };
  const c = { ...a, modifiedAt: "2026-01-02 10:00" };
  assert.equal(fileSignature(a), fileSignature({ ...a }));
  assert.notEqual(fileSignature(a), fileSignature(b));
  assert.notEqual(fileSignature(a), fileSignature(c));
});

test("diffScans: 新增/变更/移除/未变各自归类", () => {
  const prev = [
    file("/d/keep.pdf", 100, "2026-01-01 10:00"),
    file("/d/changed.pdf", 200, "2026-01-01 10:00"),
    file("/d/removed.pdf", 300, "2026-01-01 10:00"),
  ];
  const next = [
    file("/d/keep.pdf", 100, "2026-01-01 10:00"),
    file("/d/changed.pdf", 201, "2026-01-01 10:00"),
    file("/d/added.pdf", 400, "2026-01-05 10:00"),
  ];
  const diff = diffScans(prev, next);
  assert.equal(diff.added, 1, `added 实际 ${diff.added}`);
  assert.equal(diff.changed, 1, `changed 实际 ${diff.changed}`);
  assert.equal(diff.removed, 1, `removed 实际 ${diff.removed}`);
  assert.equal(diff.unchanged, 1, `unchanged 实际 ${diff.unchanged}`);
});

test("diffScans: 首次扫描（无历史）时全部算新增", () => {
  const diff = diffScans([], [file("/d/a.pdf", 1, "2026-01-01 10:00")]);
  assert.deepEqual(
    { added: diff.added, changed: diff.changed, removed: diff.removed, unchanged: diff.unchanged },
    { added: 1, changed: 0, removed: 0, unchanged: 0 },
  );
});

test("diffScans: 两次都为空时四项全零，不抛错", () => {
  const diff = diffScans(null, undefined);
  assert.equal(diff.added + diff.changed + diff.removed + diff.unchanged, 0);
});

test("toSnapshot/fromSnapshot: 往返不丢字段", () => {
  const files = [file("/d/发票.pdf", 720, "2026-06-28 09:50")];
  const snap = toSnapshot(files, { source: "示例数据", scannedAt: 1765000000000 });
  assert.equal(snap.version, SNAPSHOT_VERSION);

  const back = fromSnapshot(snap);
  assert.ok(back, "应能读回");
  assert.equal(back.source, "示例数据");
  assert.equal(back.scannedAt, 1765000000000);
  assert.equal(back.files.length, 1);
  assert.equal(back.files[0].name, "发票.pdf");
  assert.equal(back.files[0].sizeKB, 720);
});

test("fromSnapshot: 版本不符返回 null，而不是把旧数据当新数据", () => {
  assert.equal(fromSnapshot({ version: 999, files: [] }), null);
});

test("fromSnapshot: 垃圾数据返回 null 而不是抛错", () => {
  for (const bad of [null, undefined, {}, { version: SNAPSHOT_VERSION }, "not-an-object"]) {
    assert.equal(fromSnapshot(bad), null, `输入 ${JSON.stringify(bad)} 应返回 null`);
  }
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
