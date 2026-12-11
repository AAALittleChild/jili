/**
 * 零依赖 lint：只查「这个项目真正会踩的坑」，不做通用代码风格。
 *
 * 为什么不用 ESLint：本项目主张零依赖、断网可跑；引入 ESLint 等于引入几百个包。
 * 这里的规则全部对应已发生过的故障或已被写死的红线：
 *   1. 语法必须能解析（改坏一个 import 就白屏）
 *   2. 页面不得引用外链资源（SPEC：无 CDN 依赖，断网可加载）
 *   3. 禁止 var / eval / new Function（作用域与安全）
 *   4. 源码里不得出现本机绝对路径（账本与文档红线）
 *   5. src 下不得出现 .mjs（GitHub Pages 对 .mjs 返回 octet-stream，会白屏）
 *
 * 用法：node scripts/lint.mjs   退出码 0 表示通过
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const SOURCE_DIRS = ["src", "scripts", "tests"];
const PAGE_FILES = ["index.html", "sw.js"];

const problems = [];
const stats = { files: 0, syntaxChecked: 0 };

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

function report(file, line, message) {
  problems.push(`${relative(ROOT, file)}${line ? `:${line}` : ""}  ${message}`);
}

/** 1. 语法：把源码喂给 node 的模块解析器，能过就是能加载 */
function checkSyntax(file, source) {
  const result = spawnSync(process.execPath, ["--input-type=module", "--check"], {
    input: source,
    encoding: "utf8",
  });
  stats.syntaxChecked += 1;
  if (result.status !== 0) {
    const message = (result.stderr || "").split("\n").find((line) => /Error/.test(line)) ?? "语法错误";
    report(file, null, message.trim());
  }
}

/** 2. 页面不得引用外链（API 端点写在 providers.js 里属运行时配置，不算资源） */
const EXTERNAL = [
  /<script[^>]+src\s*=\s*["']https?:\/\//i,
  /<link[^>]+href\s*=\s*["']https?:\/\//i,
  /@import\s+url\(\s*["']?https?:\/\//i,
  /from\s+["']https?:\/\//i,
];

/** 3. 危险写法的行内规则（路径规则只查源码，测试里的假路径属夹具） */
const BANNED = [
  { re: /(^|[^.\w])var\s+[A-Za-z_$]/, message: "禁止 var，请用 const / let" },
  { re: /(^|[^.\w])eval\s*\(/, message: "禁止 eval" },
  { re: /new\s+Function\s*\(/, message: "禁止 new Function" },
];

/** 本机绝对路径：字符串字面量里的盘符（源码中是双反斜杠） */
const ABS_PATH = /[A-Za-z]:\\\\/;

for (const dir of SOURCE_DIRS) {
  for (const file of walk(join(ROOT, dir))) {
    if (!/\.(js|mjs)$/.test(file)) continue;
    stats.files += 1;

    if (dir === "src" && file.endsWith(".mjs")) {
      report(file, null, "src 下禁用 .mjs（Pages 会返回 octet-stream，导致白屏）");
    }

    const source = readFileSync(file, "utf8");
    checkSyntax(file, source);

    const lines = source.split("\n");
    lines.forEach((text, i) => {
      for (const rule of BANNED) {
        if (rule.re.test(text)) report(file, i + 1, rule.message);
      }
      if (dir !== "tests" && ABS_PATH.test(text)) {
        report(file, i + 1, "源码中不得出现本机绝对路径");
      }
    });
  }
}

for (const name of PAGE_FILES) {
  const file = join(ROOT, name);
  const source = readFileSync(file, "utf8");
  stats.files += 1;
  const lines = source.split("\n");
  lines.forEach((text, i) => {
    if (EXTERNAL.some((re) => re.test(text))) report(file, i + 1, "页面不得引用外链资源（需断网可用）");
  });
}

if (problems.length === 0) {
  console.log(`✔ lint 通过：${stats.files} 个文件，${stats.syntaxChecked} 个模块语法已校验`);
  process.exit(0);
}

console.error(`✗ lint 发现 ${problems.length} 处问题：`);
for (const problem of problems) console.error(`  ${problem}`);
process.exit(1);
