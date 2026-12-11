/**
 * CI 配置测试：工作流必须真的会跑测试。
 *
 * 这条测试防的是「以为接了 CI，其实 workflow 里什么都没跑」。
 */
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const WORKFLOW = join(ROOT, ".github/workflows/test.yml");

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

test("工作流文件存在", () => {
  assert.ok(existsSync(WORKFLOW), "缺少 .github/workflows/test.yml");
});

test("在 push 与 pull_request 上触发", () => {
  const yml = readFileSync(WORKFLOW, "utf8");
  assert.ok(/push:/.test(yml), "应在 push 时触发");
  assert.ok(/pull_request:/.test(yml), "应在 PR 时触发");
});

test("会执行测试与可加载性检查", () => {
  const yml = readFileSync(WORKFLOW, "utf8");
  assert.ok(yml.includes("npm test"), "必须真的跑测试");
  assert.ok(yml.includes("npm run check"), "应跑模块可加载性检查");
  assert.ok(yml.includes("actions/checkout"), "应先检出代码");
  assert.ok(yml.includes("actions/setup-node"), "应准备 Node 环境");
});

test("不依赖安装步骤（本项目零依赖）", () => {
  const yml = readFileSync(WORKFLOW, "utf8");
  assert.ok(!yml.includes("npm install"), "零依赖项目不该装包");
  assert.ok(!yml.includes("npm ci"), "没有 lockfile，不该用 npm ci");
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
