/**
 * 目录扫描健壮性：一个坏条目不能毁掉整次扫描。
 * 用假 FileSystemHandle 模拟「正常文件 / 抛错文件 / 可读子目录 / 迭代抛错的目录」。
 */
import assert from "node:assert/strict";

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

const fileEntry = (name, size = 1024) => ({
  kind: "file",
  name,
  async getFile() {
    return { name, size, type: "text/plain", lastModified: Date.now() };
  },
});

const brokenEntry = (name, message) => ({
  kind: "file",
  name,
  async getFile() {
    throw new Error(message);
  },
});

const dirEntry = (name, entries) => ({
  kind: "directory",
  name,
  values() {
    return (async function* () {
      for (const entry of entries) yield entry;
    })();
  },
});

const brokenDir = (name) => ({
  kind: "directory",
  name,
  values() {
    return (async function* () {
      throw new Error("目录迭代被文件系统拒绝");
    })();
  },
});

globalThis.window = {
  async showDirectoryPicker() {
    return dirEntry("测试根目录", [
      fileEntry("正常A.txt"),
      brokenEntry("坏文件.txt", "底层文件系统状态异常"),
      fileEntry("正常B.txt"),
      dirEntry("可读子目录", [fileEntry("子文件.txt")]),
      brokenDir("坏目录"),
      fileEntry("正常C.txt"),
    ]);
  },
};

const { pickDirectory, filesFromInput } = await import("../src/ui/adapters.js");

const result = await pickDirectory();

test("坏文件只跳过自己，后面的文件照常读到", () => {
  assert.equal(result.files.length, 4, "4 个可读文件都应进清单");
  assert.deepEqual(
    result.files.map((file) => file.name).sort(),
    ["正常A.txt", "正常B.txt", "正常C.txt", "子文件.txt"].sort(),
  );
  assert.equal(result.truncated, false, "没有超过 5000，不该报截断");
});

test("失败条目带路径、类型与原始原因，不吞掉信息", () => {
  assert.equal(result.skipped.length, 2, "坏文件与坏目录各记一条");
  const badFile = result.skipped.find((item) => item.path === "坏文件.txt");
  assert.ok(badFile, "应记下坏文件路径");
  assert.equal(badFile.kind, "file");
  assert.match(badFile.message, /文件系统状态异常/);
  const badDir = result.skipped.find((item) => item.path === "坏目录/");
  assert.ok(badDir, "应记下坏目录路径");
  assert.equal(badDir.kind, "directory");
});

test("跳过的文件不会混进 blobs，也不会被正文抽取拿到", () => {
  assert.equal(result.blobs.has("坏文件.txt"), false);
  assert.equal(result.blobs.size, 4);
});

test("入口清单仍返回空列表，不抛错", () => {
  const empty = filesFromInput([]);
  assert.equal(empty.files.length, 0);
  assert.equal(empty.truncated, false);
});

if (failures.length === 0) {
  console.log(`\n${pass} passed, 0 failed`);
  process.exit(0);
}
console.log(`\n${pass} passed, ${failures.length} failed`);
for (const failure of failures) console.log(`  ✘ ${failure.name}：${failure.message}`);
process.exit(1);
