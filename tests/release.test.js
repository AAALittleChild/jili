/**
 * 发布相关测试：版本号格式、Service Worker 的缓存清单是否指向真实存在的文件。
 *
 * 最后一条很重要——清单里写错一个路径，SW 安装就会整体失败（addAll 是全有或全无），
 * 而且失败得悄无声息。
 */
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { VERSION } from "../src/version.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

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

test("VERSION: 是可读的日期式版本号", () => {
  assert.match(VERSION, /^\d{4}\.\d{2}\.\d{2}-\d+$/, `实际 ${VERSION}`);
});

test("sw.js: 声明的每个资源都真实存在", () => {
  const sw = readFileSync(join(ROOT, "sw.js"), "utf8");
  const assets = [...sw.matchAll(/"\.\/([^"]*)"/g)].map((match) => match[1]);
  assert.ok(assets.length > 10, `应声明多个资源，实际 ${assets.length}`);

  for (const asset of assets) {
    const target = asset === "" ? join(ROOT, "index.html") : join(ROOT, asset);
    assert.ok(existsSync(target), `清单里的 ./${asset} 不存在`);
  }
});

test("sw.js: 缓存名跟着版本号走，而不是写死", () => {
  const sw = readFileSync(join(ROOT, "sw.js"), "utf8");

  assert.ok(!sw.includes('"jiili-v1"'), "缓存名不该再写死 jiili-v1");
  assert.ok(sw.includes("searchParams"), "应从注册时的查询串里读版本号");
  assert.ok(sw.includes('"v"') || sw.includes("'v'"), "查询参数应为 v");
  assert.ok(/caches\.delete/.test(sw), "activate 时应删除旧缓存");
});

test("main.js: 注册 SW 时带上版本号", () => {
  const main = readFileSync(join(ROOT, "src/ui/main.js"), "utf8");
  assert.ok(
    main.includes("sw.js?v=${VERSION}"),
    "注册地址应带 ?v=${VERSION}，否则旧缓存不会被清理",
  );
});

test("sw.js: 是网络优先，而不是缓存优先", () => {
  const sw = readFileSync(join(ROOT, "sw.js"), "utf8");

  assert.match(sw, /fetch\(request/, "应先请求网络");
  assert.ok(sw.includes("caches.match(request)"), "失败时回落到缓存");
  assert.ok(
    sw.indexOf("fetch(request") < sw.indexOf("caches.match(request)"),
    "顺序必须是先网络后缓存",
  );
});

test("sw.js: 请求必须绕过 HTTP 强缓存，否则改样式用户看不到", () => {
  const sw = readFileSync(join(ROOT, "sw.js"), "utf8");
  // no-cache 只是"允许校验"，服务器给 304 就仍会拿到旧副本；
  // reload 才是完全绕开本地缓存重新取（详见 tests/sw.test.js）。
  assert.match(sw, /fetch\(request,\s*\{\s*cache:\s*"reload"\s*\}\)/, "应以 reload 绕开 HTTP 缓存");
});

test("sw.js: 资源清单包含版本文件与入口", () => {
  const sw = readFileSync(join(ROOT, "sw.js"), "utf8");
  for (const required of ["./src/version.js", "./src/ui/main.js", "./index.html"]) {
    assert.ok(sw.includes(required), `清单缺少 ${required}`);
  }
});

test("index.html: 页脚有版本位，入口脚本存在", () => {
  const html = readFileSync(join(ROOT, "index.html"), "utf8");
  assert.ok(html.includes('id="version"'), "页脚应有版本位");
  assert.ok(html.includes('src="./src/ui/main.js"'), "入口脚本路径应正确");
});

test("manifest: 提供 192 与 512 的 PNG 图标（否则 Chrome 不提供安装入口）", () => {
  const manifest = JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8"));
  const icons = Array.isArray(manifest.icons) ? manifest.icons : [];

  const png192 = icons.find((icon) => icon.sizes === "192x192" && icon.type === "image/png");
  const png512 = icons.find((icon) => icon.sizes === "512x512" && icon.type === "image/png");

  assert.ok(png192, "缺少 192x192 PNG 图标");
  assert.ok(png512, "缺少 512x512 PNG 图标");

  for (const icon of [png192, png512]) {
    const file = join(ROOT, icon.src.replace(/^\.\//, ""));
    assert.ok(existsSync(file), `图标文件不存在：${icon.src}`);
  }
});

test("index.html: 有 iOS 的 apple-touch-icon", () => {
  const html = readFileSync(join(ROOT, "index.html"), "utf8");
  assert.ok(html.includes('rel="apple-touch-icon"'), "iOS 添加到主屏幕需要 apple-touch-icon");
  assert.ok(html.includes("icon-180.png"), "应指向 180x180 的图标");
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
