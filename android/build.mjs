/**
 * 手工 APK 构建管线：aapt2 → javac → d8 → zipalign → apksigner。
 *
 * 为什么不用 Gradle：
 *  - Gradle + AGP + Maven 依赖要 1GB 以上，本项目只有一个 WebView 壳
 *  - 手工管线只依赖 build-tools 与 platform 的 android.jar，任何人拉下仓库都能复现
 *
 * 用法：node android/build.mjs
 * 环境：JAVA_HOME 指向 JDK 17；ANDROID_SDK_ROOT 默认 D:\android-sdk
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, relative, resolve } from "node:path";
import zlib from "node:zlib";
import { readZipEntries } from "../src/core/textExtract.js";
import { writeZip } from "./zip.mjs";
import { dedupeJars } from "./dedup-deps.mjs";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const BUILD = join(HERE, "build");

const SDK = process.env.ANDROID_SDK_ROOT || "D:\\android-sdk";
const JAVA_HOME = process.env.JAVA_HOME || join(SDK, "jdk17");
const BT = join(SDK, "build-tools", "34.0.0");
const ANDROID_JAR = join(SDK, "platforms", "android-34", "android.jar");
// ML Kit 的 AAR 已由 android/fetch-mlkit.mjs 解到这里的 jars/jni/assets
const DEPS = process.env.MLKIT_DEPS || "D:\\android-sdk\\mlkit\\deps";
const HAS_MLKIT = existsSync(join(DEPS, "jars"));

const exe = (name) => join(BT, name);
const java = (name) => join(JAVA_HOME, "bin", name);
const jar = (name) => join(BT, "lib", name);

/**
 * .bat 包装器在 Windows 上会丢掉带空格参数的引号（我们路径里就有 "a test"），
 * 所以直接 java -cp <jar> <主类> 调用，参数由 spawn 原样传递。
 */
const runJar = (jarName, mainClass, args) =>
  run(java("java.exe"), ["-Xmx3g", "-cp", jar(jarName), mainClass, ...args]);

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: "pipe", encoding: "utf8", ...options });
  if (result.status !== 0) {
    const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`.trim();
    console.error(`✘ ${relative(ROOT, command) || command} ${args.join(" ")}\n${output.slice(-3000)}`);
    process.exit(1);
  }
  return result.stdout ?? "";
}

function walk(dir, filter) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, filter));
    else if (!filter || filter(full)) out.push(full);
  }
  return out;
}

function sha256(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

// ---------------------------------------------------------------- 0. 前置检查
for (const [label, path] of [
  ["build-tools", exe("aapt2.exe")],
  ["android.jar", ANDROID_JAR],
  ["javac", java("javac.exe")],
]) {
  if (!existsSync(path)) {
    console.error(`缺少 ${label}：${path}\n请先安装 Android SDK 34 与 JDK 17，并设置 JAVA_HOME。`);
    process.exit(1);
  }
}

// ---------------------------------------------------------------- 1. 准备
rmSync(BUILD, { recursive: true, force: true });
mkdirSync(BUILD, { recursive: true });

// 把网页应用整个复制进 assets/www（排除不必要的大文件）
const www = join(BUILD, "assets", "www");
mkdirSync(www, { recursive: true });
for (const item of ["index.html", "manifest.json", "src", "vendor", "public"]) {
  const from = join(ROOT, item);
  if (existsSync(from)) cpSync(from, join(www, item), { recursive: true });
}
console.log(`资源已复制：${relative(ROOT, www)}`);

// ---------------------------------------------------------------- 2. 资源
const resFlat = join(BUILD, "res.zip");
run(exe("aapt2.exe"), ["compile", "--dir", join(HERE, "res"), "-o", resFlat]);

// 版本号以网页应用为准，避免 APK 与页面版本不一致
const appVersion = (readFileSync(join(ROOT, "src", "version.js"), "utf8").match(/"([^"]+)"/) ?? [])[1] ?? "dev";
const versionCode = Number((appVersion.match(/-(\d+)$/) ?? [])[1] ?? 1);

// 把版本号写进生成的 manifest（aapt2 的 --version-name 实测不覆盖，不可靠）
const manifestPath = join(BUILD, "AndroidManifest.xml");
writeFileSync(
  manifestPath,
  readFileSync(join(HERE, "AndroidManifest.xml"), "utf8")
    .replace(/android:versionName="[^"]*"/, `android:versionName="${appVersion}"`)
    .replace(/android:versionCode="\\d+"/, `android:versionCode="${versionCode}"`),
  "utf8",
);

const unsignedBase = join(BUILD, "base.apk");
run(exe("aapt2.exe"), [
  "link",
  "-o", unsignedBase,
  "-I", ANDROID_JAR,
  "--manifest", manifestPath,
  "--java", join(BUILD, "gen"),
  "--auto-add-overlay",
  resFlat,
]);
console.log("资源已打包");

// ---------------------------------------------------------------- 3. Java
const sources = walk(join(HERE, "java"), (file) => file.endsWith(".java"))
  .concat(walk(join(BUILD, "gen"), (file) => file.endsWith(".java")));
const classesDir = join(BUILD, "classes");
mkdirSync(classesDir, { recursive: true });
const depJars = HAS_MLKIT ? dedupeJars(readdirSync(join(DEPS, "jars")).filter((n) => n.endsWith(".jar"))).kept.map((n) => join(DEPS, "jars", n)) : [];
const classpath = [ANDROID_JAR, ...depJars].join(";");

run(java("javac.exe"), [
  "-encoding", "UTF-8",
  "--release", "11",
  "-classpath", classpath,
  "-d", classesDir,
  ...sources,
]);
console.log(`Java 编译完成：${sources.length} 个源文件`);

// ---------------------------------------------------------------- 4. dex
const dexDir = join(BUILD, "dex");
mkdirSync(dexDir, { recursive: true });
const classFiles = walk(classesDir, (file) => file.endsWith(".class"));
runJar("d8.jar", "com.android.tools.r8.D8", [
  "--release",
  "--lib", ANDROID_JAR,
  "--output", dexDir,
  ...classFiles,
  ...depJars,
]);
console.log("dex 生成完成");

// ---------------------------------------------------------------- 5. 重新打包（保证路径用正斜杠）
const rebuilt = join(BUILD, "packed.apk");
{
  const baseEntries = await readZipEntries(new Uint8Array(readFileSync(unsignedBase)), zlib.inflateRawSync);
  const entries = [];
  for (const [name, data] of baseEntries) {
    entries.push({ name: name.replace(/\\/g, "/"), data: Buffer.from(data) });
  }

  // assets/www/**（正斜杠）
  for (const file of walk(www, () => true)) {
    const name = "assets/www/" + relative(www, file).replace(/\\/g, "/");
    entries.push({ name, data: readFileSync(file) });
  }

  // classes.dex
  for (const file of walk(dexDir, (item) => item.endsWith(".dex"))) {
    entries.push({ name: relative(dexDir, file).replace(/\\/g, "/"), data: readFileSync(file), store: true });
  }

  // ML Kit 的模型文件（bundled 模型就藏在这里）
  if (HAS_MLKIT && existsSync(join(DEPS, "assets"))) {
    for (const file of walk(join(DEPS, "assets"), () => true)) {
      const name = "assets/" + relative(join(DEPS, "assets"), file).replace(/\\/g, "/");
      entries.push({ name, data: readFileSync(file) });
    }
  }

  // ML Kit 的原生库
  if (HAS_MLKIT && existsSync(join(DEPS, "jni"))) {
    for (const file of walk(join(DEPS, "jni"), (item) => item.endsWith(".so"))) {
      // 解包时保留了 AAR 里的 jni/ 前缀，这里要剥掉：APK 内必须是 lib/<abi>/xxx.so
      const rel = relative(join(DEPS, "jni"), file).replace(/\\/g, "/").replace(/^jni\//, "");
      const name = rel.startsWith("lib/") ? rel : "lib/" + rel;
      entries.push({ name, data: readFileSync(file), store: true });
    }
  }

  writeFileSync(rebuilt, writeZip(entries));
  console.log(`重新打包：${entries.length} 个条目，路径已规范化`);
}

// ---------------------------------------------------------------- 6. 对齐 + 签名
const aligned = join(BUILD, "aligned.apk");
run(exe("zipalign.exe"), ["-f", "4", rebuilt, aligned]);

const keystore = join(HERE, "debug.keystore");
if (!existsSync(keystore)) {
  run(java("keytool.exe"), [
    "-genkeypair", "-v",
    "-keystore", keystore,
    "-alias", "androiddebugkey",
    "-storepass", "android",
    "-keypass", "android",
    "-keyalg", "RSA",
    "-keysize", "2048",
    "-validity", "10000",
    "-dname", "CN=Android Debug,O=Android,C=US",
  ]);
  console.log("已生成调试签名（仅用于自测安装）");
}

const out = join(BUILD, `jiili-${appVersion}.apk`);
runJar("apksigner.jar", "com.android.apksigner.ApkSignerTool", [
  "sign",
  "--ks", keystore,
  "--ks-pass", "pass:android",
  "--key-pass", "pass:android",
  "--ks-key-alias", "androiddebugkey",
  "--out", out,
  aligned,
]);
runJar("apksigner.jar", "com.android.apksigner.ApkSignerTool", ["verify", "--print-certs", out]);

// ---------------------------------------------------------------- 7. 报告
const size = (statSync(out).size / (1024 * 1024)).toFixed(2);
const badging = run(exe("aapt2.exe"), ["dump", "badging", out]);
const summary = {
  version: appVersion,
  apk: relative(ROOT, out),
  bytes: statSync(out).size,
  sha256: sha256(out),
  package: (badging.match(/package: name='([^']+)'/) ?? [])[1],
  versionName: (badging.match(/versionName='([^']+)'/) ?? [])[1],
  sdkVersion: (badging.match(/sdkVersion:'(\d+)'/) ?? [])[1],
  targetSdk: (badging.match(/targetSdkVersion:'(\d+)'/) ?? [])[1],
};

writeFileSync(join(BUILD, "apk-report.json"), JSON.stringify(summary, null, 2), "utf8");
// 同时写一份进仓库：安装说明里的 SHA-256 必须能被人核对
writeFileSync(
  join(HERE, "apk-latest.json"),
  JSON.stringify({ ...summary, builtAt: new Date().toISOString() }, null, 2) + "\n",
  "utf8",
);
console.log("");
console.log("APK 构建完成");
console.log(`  路径   ${summary.apk}`);
console.log(`  大小   ${size} MB`);
console.log(`  包名   ${summary.package} · ${summary.versionName}`);
console.log(`  SDK    ${summary.sdkVersion} → ${summary.targetSdk}`);
console.log(`  SHA256 ${summary.sha256}`);
