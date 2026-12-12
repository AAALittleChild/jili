/**
 * 极简 Maven 解析器：把 ML Kit 及其传递依赖下下来、拆成「class jar + jni so + assets」。
 *
 * 为什么需要：手工管线没有 Gradle，AAR 里的 classes.jar / jniLibs / assets 得自己解。
 * 只处理我们需要的：compile/runtime 依赖，跳过 test/provided。
 */
import { mkdirSync, writeFileSync, existsSync, readFileSync, readdirSync, cpSync } from "node:fs";
import { dirname, join } from "node:path";
import zlib from "node:zlib";
import { readZipEntries } from "../src/core/textExtract.js";

const REPO = "https://dl.google.com/dl/android/maven2";
const OUT = process.argv[2] || "D:\\android-sdk\\mlkit\\deps";
const ROOTS = (process.argv[3] || "com.google.mlkit:text-recognition-chinese:16.0.1").split(",");

const visited = new Set();
const artifacts = [];

function parseCoords(text) {
  const [group, artifact, version] = text.trim().split(":");
  return { group, artifact, version };
}

async function fetchText(url) {
  const response = await fetch(url);
  if (!response.ok) return null;
  return response.text();
}

async function fetchBytes(url) {
  const response = await fetch(url);
  if (!response.ok) return null;
  return new Uint8Array(await response.arrayBuffer());
}

/** 从 POM 里抽出依赖（只要 compile/runtime） */
function dependenciesOf(pom) {
  const deps = [];
  const blocks = pom.matchAll(/<dependency>([\s\S]*?)<\/dependency>/g);
  for (const block of blocks) {
    const text = block[1];
    const group = (text.match(/<groupId>([^<]+)<\/groupId>/) ?? [])[1];
    const artifact = (text.match(/<artifactId>([^<]+)<\/artifactId>/) ?? [])[1];
    const version = (text.match(/<version>([^<]+)<\/version>/) ?? [])[1];
    const scope = (text.match(/<scope>([^<]+)<\/scope>/) ?? [])[1] ?? "compile";
    const type = (text.match(/<type>([^<]+)<\/type>/) ?? [])[1] ?? "jar";
    const optional = /<optional>true<\/optional>/.test(text);
    if (!group || !artifact || !version) continue;
    if (scope === "test" || scope === "provided" || optional) continue;
    deps.push({ group, artifact, version, type });
  }
  return deps;
}

function pathOf({ group, artifact, version }, ext) {
  return `${group.replace(/\./g, "/")}/${artifact}/${version}/${artifact}-${version}.${ext}`;
}

async function resolve(coords) {
  const key = `${coords.group}:${coords.artifact}:${coords.version}`;
  if (visited.has(key)) return;
  visited.add(key);

  const pomUrl = `${REPO}/${pathOf(coords, "pom")}`;
  const pom = await fetchText(pomUrl);
  if (!pom) {
    console.warn(`  ! 取不到 POM：${key}`);
    return;
  }

  const deps = dependenciesOf(pom);
  artifacts.push({ ...coords, deps: deps.length });

  for (const dep of deps) {
    await resolve(dep);
  }
}

async function unpack(aarBytes, target, label) {
  const entries = await readZipEntries(aarBytes, zlib.inflateRawSync);
  mkdirSync(target, { recursive: true });

  for (const [name, data] of entries) {
    const lower = name.toLowerCase();

    if (lower === "classes.jar") {
      mkdirSync(join(OUT, "jars"), { recursive: true });
      writeFileSync(join(OUT, "jars", `${label}.jar`), Buffer.from(data));
      continue;
    }

    if (lower.startsWith("jni/") && lower.endsWith(".so")) {
      const dest = join(OUT, "jni", name);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, Buffer.from(data));
      continue;
    }

    if (lower.startsWith("assets/") && !lower.endsWith("/")) {
      const dest = join(OUT, "assets", name.slice("assets/".length));
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, Buffer.from(data));
    }
  }
}

console.log(`解析 ${ROOTS.length} 个根依赖…`);
for (const root of ROOTS) await resolve(parseCoords(root));

console.log(`共 ${artifacts.length} 个构件：`);
let totalBytes = 0;

for (const coords of artifacts) {
  const label = `${coords.group}:${coords.artifact}:${coords.version}`;
  const dir = join(OUT, "raw", coords.artifact);

  for (const ext of ["aar", "jar"]) {
    const bytes = await fetchBytes(`${REPO}/${pathOf(coords, ext)}`);
    if (!bytes) continue;

    totalBytes += bytes.length;
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${coords.artifact}-${coords.version}.${ext}`), Buffer.from(bytes));

    if (ext === "aar") await unpack(bytes, dir, `${coords.artifact}-${coords.version}`);
    else {
      mkdirSync(join(OUT, "jars"), { recursive: true });
      writeFileSync(join(OUT, "jars", `${coords.artifact}-${coords.version}.jar`), Buffer.from(bytes));
    }
    console.log(`  ${label} .${ext}  ${(bytes.length / 1024 / 1024).toFixed(1)} MB`);
    break;
  }
}

const jars = existsSync(join(OUT, "jars")) ? readdirSync(join(OUT, "jars")).length : 0;
const soFiles = existsSync(join(OUT, "jni")) ? readdirSync(join(OUT, "jni"), { recursive: true }).filter((f) => String(f).endsWith(".so")).length : 0;
const assets = existsSync(join(OUT, "assets")) ? readdirSync(join(OUT, "assets"), { recursive: true }).length : 0;

console.log("");
console.log(`下载合计 ${(totalBytes / 1024 / 1024).toFixed(1)} MB`);
console.log(`class jar ${jars} 个 · so ${soFiles} 个 · assets ${assets} 项`);
console.log(`输出目录 ${OUT}`);
