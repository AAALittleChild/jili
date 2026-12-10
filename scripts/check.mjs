/**
 * 零依赖「模块可加载」检查 —— 替代 tsc/eslint 的最小防线。
 * 把 src 下每个模块真的 import 一遍：语法错、导入路径写错、顶层副作用炸掉，
 * 都会在这里暴露，而不是等用户打开页面看到白屏。
 */
import { readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else if (/\.(mjs|js)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const files = (await walk(join(ROOT, "src"))).sort();
let failed = 0;

for (const file of files) {
  try {
    await import(pathToFileURL(file).href);
    console.log(`✔ ${file.slice(ROOT.length + 1)}`);
  } catch (error) {
    failed += 1;
    console.log(`✘ ${file.slice(ROOT.length + 1)}`);
    console.log(`    ${error.message}`);
  }
}

console.log(`\n${files.length - failed}/${files.length} 个模块可加载`);
if (failed > 0) process.exit(1);
