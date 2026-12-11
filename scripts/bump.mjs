/**
 * 发版：把 src/version.js 里的版本号自增，并校验格式。
 * 用法：node scripts/bump.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { nextVersion } from "../src/core/versioning.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FILE = join(ROOT, "src/version.js");

const source = readFileSync(FILE, "utf8");
const match = source.match(/VERSION\s*=\s*"([^"]+)"/);
if (!match) {
  console.error("找不到 VERSION 常量");
  process.exit(1);
}

const current = match[1];
const next = nextVersion(current);

writeFileSync(FILE, source.replace(`"${current}"`, `"${next}"`), "utf8");
console.log(`版本：${current} → ${next}`);
