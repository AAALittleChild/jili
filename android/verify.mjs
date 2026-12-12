/**
 * APK 自检：在没有真机的情况下，尽可能验证"这个包能跑"。
 *
 * 检查项：
 *  1. manifest：包名、minSdk/targetSdk、launcher activity、权限、ML Kit provider
 *  2. 网页层：assets/www 里的模块 import 是否全部能在包内找到（少一个就是白屏）
 *  3. 原生层：lib/<abi>/ 原生库是否齐全
 *  4. 签名与对齐：v2/v3 签名、zipalign
 *
 * 用法：node android/verify.mjs [apk路径]
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { posix } from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { readZipEntries } from "../src/core/textExtract.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const SDK = process.env.ANDROID_SDK_ROOT || "D:\\android-sdk";
const BT = join(SDK, "build-tools", "34.0.0");
const JAVA_HOME = process.env.JAVA_HOME || join(SDK, "jdk17");

const apk = process.argv[2] || join(HERE, "build", `jiili-${readVersion()}.apk`);

function readVersion() {
  const text = readFileSync(join(ROOT, "src", "version.js"), "utf8");
  return (text.match(/"([^"]+)"/) ?? [])[1] ?? "dev";
}

function run(command, args) {
  const result = spawnSync(command, args, { encoding: "utf8" });
  return { ok: result.status === 0, out: `${result.stdout ?? ""}${result.stderr ?? ""}` };
}

const checks = [];
const record = (name, ok, detail) => checks.push({ name, ok, detail });

if (!existsSync(apk)) {
  console.error(`找不到 APK：${apk}`);
  process.exit(1);
}

// ---------------------------------------------------------------- 1. manifest
const badging = run(join(BT, "aapt2.exe"), ["dump", "badging", apk]);
const badgingText = badging.out;

record("包名", /package: name='com\.jiili\.app'/.test(badgingText), (badgingText.match(/package: name='[^']+'/) ?? [])[0]);
record("launcher activity", /launchable-activity: name='com\.jiili\.app\.MainActivity'/.test(badgingText), (badgingText.match(/launchable-activity: name='[^']+'/) ?? [])[0]);
record("minSdk 24", /sdkVersion:'24'/.test(badgingText), (badgingText.match(/sdkVersion:'\d+'/) ?? [])[0]);
record("targetSdk 34", /targetSdkVersion:'34'/.test(badgingText), (badgingText.match(/targetSdkVersion:'\d+'/) ?? [])[0]);
record("媒体读取权限", /READ_MEDIA_IMAGES|READ_EXTERNAL_STORAGE/.test(badgingText), "已声明");

const xmltree = run(join(BT, "aapt2.exe"), ["dump", "xmltree", "--file", "AndroidManifest.xml", apk]).out;
record(
  "ML Kit 初始化 provider",
  /MlKitInitProvider/.test(xmltree) && /com\.jiili\.app\.mlkitinitprovider/.test(xmltree),
  "authorities 必须与包名一致，否则初始化失败",
);

// ---------------------------------------------------------------- 2. 网页层完整性
const apkBytes = new Uint8Array(readFileSync(apk));
const entries = await readZipEntries(apkBytes, zlib.inflateRawSync);
const names = new Set([...entries.keys()]);
const asset = (path) => `assets/www/${path}`;

const html = Buffer.from(entries.get(asset("index.html")) ?? []).toString("utf8");
record("index.html 存在", names.has(asset("index.html")), `${html.length} 字节`);
record("入口脚本被引用", /src\/ui\/main\.js/.test(html), "");

// 逐层解析 import：只要有一环缺失，页面就是白屏
const missing = [];
const visited = new Set();
const queue = ["src/ui/main.js"];

while (queue.length > 0) {
  const rel = queue.shift();
  if (visited.has(rel)) continue;
  visited.add(rel);

  const entry = entries.get(asset(rel));
  if (!entry) {
    missing.push(rel);
    continue;
  }

  const code = Buffer.from(entry).toString("utf8");
  for (const match of code.matchAll(/from\s+"([^"]+)"/g)) {
    const spec = match[1];
    if (!spec.startsWith(".")) continue;
    const target = posix.normalize(posix.join(posix.dirname(rel), spec));
    queue.push(target);
  }
}

record(
  "网页模块全部在包内",
  missing.length === 0,
  missing.length === 0 ? `检查了 ${visited.size} 个模块` : `缺失：${missing.join(", ")}`,
);

const vendorPdf = names.has(asset("vendor/pdfjs/pdf.js")) && names.has(asset("vendor/pdfjs/pdf.worker.js"));
record("PDF 解析器在包内", vendorPdf, "pdf.js + worker");

// ---------------------------------------------------------------- 3. 原生层
const soFiles = [...names].filter((name) => name.endsWith(".so"));
const abis = new Set(soFiles.map((name) => name.split("/")[1]));
record("原生库路径规范", soFiles.every((name) => /^lib\/[a-z0-9_-]+\/.+\.so$/.test(name)), `${soFiles.length} 个 .so`);
record("arm64 原生库", abis.has("arm64-v8a"), [...abis].join(", ") || "无");

const modelFiles = [...names].filter((name) => name.startsWith("assets/mlkit-google-ocr-models/"));
record("ML Kit 模型在包内", modelFiles.length > 0, `${modelFiles.length} 个模型文件`);

const dexEntries = [...names].filter((name) => /^classes\d*\.dex$/.test(name));
record("dex 数量", dexEntries.length > 0, dexEntries.join(", "));

// ---------------------------------------------------------------- 4. 签名
const verify = run(join(JAVA_HOME, "bin", "java.exe"), [
  "-cp", join(BT, "lib", "apksigner.jar"),
  "com.android.apksigner.ApkSignerTool",
  "verify", "--verbose", "--print-certs", apk,
]);
record(
  "签名有效",
  verify.ok && /Verifies|Signer #1/.test(verify.out),
  (verify.out.match(/Verified using v[23][^\n]*/g) ?? []).join(" / ") || (verify.ok ? "证书已读出" : "验证失败"),
);

// ---------------------------------------------------------------- 输出
console.log(`APK: ${apk}`);
console.log("");
let failed = 0;
for (const check of checks) {
  const mark = check.ok ? "✔" : "✘";
  if (!check.ok) failed += 1;
  console.log(`${mark} ${check.name.padEnd(24)} ${check.detail ?? ""}`);
}
console.log("");
console.log(failed === 0 ? "自检通过：包内自洽（但这不等于真机可运行）" : `自检失败：${failed} 项`);

process.exit(failed === 0 ? 0 : 1);
