/**
 * APK 自检脚本的测试。
 *
 * 本机装了 SDK 与 APK 时真跑一遍；CI（没有 SDK）时只校验脚本与说明存在，
 * 免得因为环境缺失把构建判红。
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SDK = process.env.ANDROID_SDK_ROOT || "D:\\android-sdk";
const APK = join(ROOT, "android", "build", `jiili-${version()}.apk`);

function version() {
  const text = readFileSync(join(ROOT, "src", "version.js"), "utf8");
  return (text.match(/"([^"]+)"/) ?? [])[1] ?? "dev";
}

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

test("自检脚本存在且检查项覆盖 manifest / 网页层 / 原生层 / 签名", () => {
  const script = readFileSync(join(ROOT, "android", "verify.mjs"), "utf8");
  for (const keyword of ["launchable-activity", "MlKitInitProvider", "网页模块全部在包内", "arm64", "签名有效"]) {
    assert.ok(script.includes(keyword), `自检应包含 ${keyword}`);
  }
});

const hasSdk = existsSync(join(SDK, "build-tools", "34.0.0", "aapt2.exe"));
const hasApk = existsSync(APK);

if (hasSdk && hasApk) {
  test("对当前 APK 跑自检：应全部通过", () => {
    const result = spawnSync(process.execPath, [join(ROOT, "android", "verify.mjs"), APK], {
      encoding: "utf8",
      env: { ...process.env, ANDROID_SDK_ROOT: SDK },
    });
    assert.equal(result.status, 0, `自检未通过：\n${result.stdout ?? ""}${result.stderr ?? ""}`.slice(0, 2000));
    assert.match(result.stdout ?? "", /自检通过/);
  });
} else {
  console.log("… 本机没有 SDK 或 APK，跳过真跑自检（CI 环境属正常）");
}

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
