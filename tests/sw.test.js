/**
 * 更新策略测试：按 F5 就该是最新版，不该要求用户记住 Ctrl+Shift+R。
 *
 * 三层缓存会各自独立地让页面"看起来没更新"：
 *   1. 浏览器 HTTP 缓存（GitHub Pages 给 JS 10 分钟）
 *   2. Service Worker 自己（脚本本体可能被缓存到下次更新检查）
 *   3. 新 SW 已接管，但当前页面仍在旧 SW 下，需要一次 reload 才换过来
 * 这里守住对应的三条实现。
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SW = readFileSync(join(ROOT, "sw.js"), "utf8");
const MAIN = readFileSync(join(ROOT, "src/ui/main.js"), "utf8");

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

test("SW 取网络时用 cache:reload（no-cache 仍可能命中 304 旧副本）", () => {
  assert.ok(SW.includes('cache: "reload"'), '应使用 cache: "reload"');
  assert.ok(!SW.includes('cache: "no-cache"'), "不该再用 no-cache");
});

test("SW 注册时禁用 HTTP 缓存比对（updateViaCache: none）", () => {
  assert.ok(MAIN.includes('updateViaCache: "none"'), "注册参数应含 updateViaCache: none");
  assert.ok(MAIN.includes("registration.update?.()"), "每次加载都应主动检查更新");
});

test("新版本接管后自动刷新一次，且不会循环", () => {
  assert.ok(MAIN.includes('"controllerchange"'), "应监听 controllerchange");
  assert.ok(MAIN.includes("swReloaded"), "应有一次性标记，避免反复刷新");
  assert.ok(MAIN.includes("hadController"), "首次安装不该触发刷新");
});

test("预缓存清单包含新增模块（否则离线会缺文件）", () => {
  for (const asset of ["advice.js", "place.js", "evalset.js", "listView.js", "extractWorker.js"]) {
    assert.ok(SW.includes(asset), `ASSETS 应包含 ${asset}`);
  }
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
