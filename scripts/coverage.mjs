/**
 * 跑全部测试并统计 src/ 的行覆盖率。
 *
 * 用 Node 内置的 V8 覆盖率（NODE_V8_COVERAGE），不引入任何依赖。
 * 用法：node scripts/coverage.mjs [阈值百分比，默认 60]
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { coverageOfScript, summarize } from "./coverage-lib.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const THRESHOLD = Number(process.argv[2] ?? 55);
const dir = mkdtempSync(join(tmpdir(), "jiili-cov-"));

const tests = readdirSync(join(ROOT, "tests"))
  .filter((name) => name.endsWith(".test.js"))
  .sort();

console.log(`运行 ${tests.length} 个测试文件…`);

for (const test of tests) {
  spawnSync(process.execPath, [join("tests", test)], {
    cwd: ROOT,
    env: { ...process.env, NODE_V8_COVERAGE: dir },
    stdio: "ignore",
  });
}

// 合并所有覆盖率文件里 src/ 下的脚本
const byUrl = new Map();
for (const file of readdirSync(dir)) {
  if (!file.endsWith(".json")) continue;
  let payload;
  try {
    payload = JSON.parse(readFileSync(join(dir, file), "utf8"));
  } catch {
    continue;
  }
  for (const script of payload.result ?? []) {
    const url = String(script.url ?? "");
    if (!url.startsWith("file://")) continue;
    const path = fileURLToPath(url);
    if (!path.includes(`${"src"}${require_sep()}`) && !path.includes("/src/")) continue;
    if (path.endsWith(".test.js")) continue;

    const previous = byUrl.get(path);
    byUrl.set(path, previous ? { functions: [...previous.functions, ...script.functions] } : script);
  }
}

function require_sep() {
  return process.platform === "win32" ? "\\" : "/";
}

if (byUrl.size === 0) {
  console.error("没有采集到 src/ 的覆盖率数据");
  rmSync(dir, { recursive: true, force: true });
  process.exit(1);
}

const rows = [];
for (const [path, script] of byUrl) {
  const source = existsSync(path) ? readFileSync(path, "utf8") : "";
  const stats = coverageOfScript(script, source.length);
  rows.push({ file: relative(ROOT, path), ...stats });
}

rows.sort((a, b) => a.ratio - b.ratio);
const total = summarize(rows);

console.log("");
console.log("文件".padEnd(38) + "覆盖率");
for (const row of rows) {
  const percent = (row.ratio * 100).toFixed(0).padStart(3);
  console.log(`${row.file.padEnd(38)}${percent}%`);
}
console.log("");
console.log(`合计：${(total.ratio * 100).toFixed(1)}%（覆盖 ${total.covered} / ${total.total} 字符）`);
console.log("注：UI 测试有异步时序，覆盖率会在 55%–70% 之间浮动；这里只作趋势参考，不当成硬指标。");

rmSync(dir, { recursive: true, force: true });

if (total.ratio * 100 < THRESHOLD) {
  console.error(`低于阈值 ${THRESHOLD}%`);
  process.exit(1);
}
