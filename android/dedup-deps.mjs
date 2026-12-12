/**
 * 依赖去重：同一个 artifact 只保留最高版本。
 *
 * Maven 里不同库会各自声明同一 artifact 的不同版本（比如 core 1.9.0 与 1.3.0），
 * 全塞给 d8 会报 "Type ... is defined multiple times"。
 */
import { readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

/** 比较点分版本号，返回正数表示 a 更大 */
export function compareVersion(a, b) {
  const left = String(a).split(/[.-]/).map((part) => Number.parseInt(part, 10));
  const right = String(b).split(/[.-]/).map((part) => Number.parseInt(part, 10));
  const length = Math.max(left.length, right.length);

  for (let i = 0; i < length; i += 1) {
    const x = Number.isFinite(left[i]) ? left[i] : 0;
    const y = Number.isFinite(right[i]) ? right[i] : 0;
    if (x !== y) return x - y;
  }
  return 0;
}

/**
 * @param {string[]} names jar 文件名，形如 core-1.9.0.jar / play-services-base-18.1.0.jar
 * @returns {{kept:string[], dropped:{name:string, reason:string}[]}}
 */
export function dedupeJars(names) {
  const best = new Map();
  const dropped = [];

  for (const name of names) {
    const match = String(name).match(/^(.*?)-(\d+(?:\.\d+)*(?:[-.][A-Za-z0-9]+)?)\.jar$/);
    if (!match) {
      dropped.push({ name, reason: "无法识别版本" });
      continue;
    }
    const [, artifact, version] = match;
    const previous = best.get(artifact);
    if (!previous || compareVersion(version, previous.version) > 0) {
      if (previous) dropped.push({ name: previous.name, reason: `被 ${version} 覆盖` });
      best.set(artifact, { name, version });
    } else {
      dropped.push({ name, reason: `低于 ${previous.version}` });
    }
  }

  return { kept: [...best.values()].map((item) => item.name).sort(), dropped };
}

// 命令行用法：node android/dedup-deps.mjs <jarDir>
if (process.argv[1] && process.argv[1].endsWith("dedup-deps.mjs")) {
  const dir = process.argv[2];
  if (!dir || !existsSync(dir)) {
    console.error("用法：node android/dedup-deps.mjs <jarDir>");
    process.exit(1);
  }
  const names = readdirSync(dir).filter((name) => name.endsWith(".jar"));
  const result = dedupeJars(names);
  const paths = result.kept.map((name) => join(dir, name));

  if (process.argv.includes("--json")) {
    // 给脚本用：只输出路径数组，不掺人类可读文字
    console.log(JSON.stringify(paths));
  } else {
    console.log(`保留 ${result.kept.length} 个，丢弃 ${result.dropped.length} 个`);
    console.log(paths.join("\n"));
  }
}
