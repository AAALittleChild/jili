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

test("sw.js: 是网络优先，而不是缓存优先", () => {
  const sw = readFileSync(join(ROOT, "sw.js"), "utf8");
  assert.ok(sw.includes("fetch(request)"), "应先请求网络");
  assert.ok(sw.includes("caches.match(request)"), "失败时回落到缓存");
  assert.ok(
    sw.indexOf("fetch(request)") < sw.indexOf("caches.match(request)"),
    "顺序必须是先网络后缓存",
  );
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

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
