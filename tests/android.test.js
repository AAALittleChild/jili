/**
 * Android 打包管线测试。
 *
 * 重点测我们自写的 zip 写入器：APK 的 assets 路径必须是正斜杠，
 * 否则装到手机上所有页面都读不到（aapt2 在 Windows 上就踩过这个坑）。
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { writeZip, crc32 } from "../android/zip.mjs";
import { readZipEntries } from "../src/core/textExtract.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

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

await test("crc32 与标准值一致", () => {
  assert.equal(crc32(Buffer.from("123456789")), 0xcbf43926);
});

await test("写出的 zip 能被自己的解析器读回，内容不变", async () => {
  const zip = writeZip([
    { name: "assets/www/index.html", data: Buffer.from("<h1>迹理</h1>") },
    { name: "classes.dex", data: Buffer.from([1, 2, 3, 4, 5]), store: true },
  ]);

  const entries = await readZipEntries(new Uint8Array(zip), zlib.inflateRawSync);
  assert.equal(entries.size, 2);
  assert.ok(entries.has("assets/www/index.html"));
  assert.equal(Buffer.from(entries.get("assets/www/index.html")).toString("utf8"), "<h1>迹理</h1>");
  assert.deepEqual([...Buffer.from(entries.get("classes.dex"))], [1, 2, 3, 4, 5]);
});

await test("反斜杠路径会被规范成正斜杠（Android 只认 /）", async () => {
  const zip = writeZip([{ name: "assets\\www\\src\\ui\\main.js", data: Buffer.from("export const x = 1;") }]);
  const entries = await readZipEntries(new Uint8Array(zip), zlib.inflateRawSync);

  assert.ok(entries.has("assets/www/src/ui/main.js"), `实际条目：${[...entries.keys()].join(",")}`);
  assert.equal([...entries.keys()].filter((name) => name.includes("\\")).length, 0, "不该出现反斜杠");
});

await test("同样的输入产出同样的字节（构建可复现）", async () => {
  const a = writeZip([{ name: "a.txt", data: Buffer.from("hello") }]);
  const b = writeZip([{ name: "a.txt", data: Buffer.from("hello") }]);
  assert.deepEqual([...a], [...b]);
});

await test("AndroidManifest 的包名与 SDK 范围正确", () => {
  const manifest = readFileSync(join(ROOT, "android", "AndroidManifest.xml"), "utf8");
  assert.ok(manifest.includes('package="com.jiili.app"'), "包名应为 com.jiili.app");
  assert.match(manifest, /minSdkVersion="24"/, "最低支持 Android 7");
  assert.match(manifest, /targetSdkVersion="34"/, "目标 API 34");
  assert.ok(manifest.includes("READ_MEDIA_IMAGES"), "需要媒体读取权限");
});

await test("仓库里记录了 APK 的版本与 SHA-256（可核对）", () => {
  const report = JSON.parse(readFileSync(join(ROOT, "android", "apk-latest.json"), "utf8"));
  assert.match(report.sha256, /^[0-9a-f]{64}$/, "SHA-256 应是 64 位十六进制");
  assert.ok(report.bytes > 100000, "APK 体积应合理");
  assert.equal(report.package, "com.jiili.app");
  assert.match(report.versionName, /^\d{4}\.\d{2}\.\d{2}-\d+$/, "版本号格式应与网页一致");
});

await test("构建脚本从网页版本号取版本，避免两边不一致", () => {
  const build = readFileSync(join(ROOT, "android", "build.mjs"), "utf8");
  assert.ok(build.includes("src\", \"version.js") || build.includes('"src", "version.js"'), "应读取 src/version.js");
  assert.ok(build.includes("versionName"), "应把版本写进 manifest");
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
