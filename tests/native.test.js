/**
 * 原生桥适配层测试。
 *
 * 这些函数在浏览器里也会被加载（只是桥不存在），所以必须做到"没有桥也不出错"。
 */
import assert from "node:assert/strict";
import { parseNative, locationOf, toRecords, lazyBlob, hasNative, hasOcr, isImageName, ocrImage } from "../src/ui/native.js";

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

await test("浏览器里没有桥时，hasNative 为 false", () => {
  assert.equal(hasNative(), false);
});

await test("parseNative：坏 JSON 不抛错", () => {
  assert.deepEqual(parseNative("not json"), { error: "bad-json" });
  assert.deepEqual(parseNative(null), { error: "bad-json" });
  assert.deepEqual(parseNative('{"a":1}'), { a: 1 });
});

await test("locationOf：从路径里取目录名", () => {
  assert.equal(locationOf("/storage/emulated/0/DCIM/相册/a.jpg", "a.jpg"), "相册");
  assert.equal(locationOf("a.jpg", "a.jpg"), "手机");
  assert.equal(locationOf("", "a.jpg"), "手机");
});

await test("toRecords：转成内核记录，类型按扩展名推断", () => {
  const records = toRecords([
    { uri: "content://x/1", name: "发票_2025.pdf", path: "/sdcard/Download/发票_2025.pdf", sizeKB: 120, modifiedAt: "2025-11-01 10:00", mime: "application/pdf" },
    { uri: "content://x/2", name: "IMG_0001.jpg", path: "/sdcard/DCIM/Camera/IMG_0001.jpg", sizeKB: 2400, modifiedAt: "2026-01-02 09:00", mime: "image/jpeg" },
  ]);

  assert.equal(records.length, 2);
  assert.equal(records[0].id, "content://x/1");
  assert.equal(records[0].type, "pdf");
  assert.equal(records[0].location, "Download");
  assert.equal(records[1].type, "image");
  assert.equal(records[1].location, "Camera");
  assert.equal(records[1].sizeKB, 2400);
});

await test("toRecords：脏数据被过滤，不产生假记录", () => {
  const records = toRecords([null, { name: "" }, { name: "ok.txt" }, { noName: true }]);
  assert.equal(records.length, 1);
  assert.equal(records[0].name, "ok.txt");
});

await test("lazyBlob：没有桥时报错，而不是静默返回空内容", async () => {
  const blob = lazyBlob("content://x/1", 10);
  assert.equal(blob.size, 10 * 1024);
  await assert.rejects(() => blob.arrayBuffer(), /./, "没有桥时应抛错");
});

await test("isImageName：只把图片扩展名当成图片", () => {
  for (const name of ["a.jpg", "b.JPEG", "c.png", "d.webp", "e.heic"]) {
    assert.equal(isImageName(name), true, `${name} 应识别为图片`);
  }
  for (const name of ["a.pdf", "b.docx", "c.txt", "d.mp4", ""]) {
    assert.equal(isImageName(name), false, `${name} 不该被当成图片`);
  }
});

await test("没有 OCR 桥时，ocrImage 如实返回 no-ocr", async () => {
  assert.equal(hasOcr(), false);
  const result = await ocrImage("content://x/1");
  assert.equal(result.error, "no-ocr");
  assert.equal(result.text, "");
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
