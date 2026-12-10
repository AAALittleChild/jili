/**
 * 适配器测试：把「浏览器给的目录选择结果」翻译成内核认识的扁平清单。
 *
 * 这一层是 PC / Android 的分界点——只要两个平台都产出同样的清单形状，
 * 内核和界面就完全不用改。所以它必须被测试盯住。
 */
import assert from "node:assert/strict";
import { filesFromInput, MAX_FILES } from "../src/ui/adapters.js";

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

/** 伪造 <input type=file> 给出的 File 对象 */
function fakeFile(relativePath, sizeBytes, modifiedMs = Date.UTC(2026, 0, 8, 9, 0)) {
  return {
    name: relativePath.split("/").pop(),
    size: sizeBytes,
    lastModified: modifiedMs,
    type: "",
    webkitRelativePath: relativePath,
  };
}

test("filesFromInput: 把相对路径拆成 path 与顶层目录", () => {
  const { files } = filesFromInput([fakeFile("我的手机/DCIM/身份证_正面.jpg", 2.4 * 1024 * 1024)]);
  assert.equal(files.length, 1);
  assert.equal(files[0].path, "我的手机/DCIM/身份证_正面.jpg");
  assert.equal(files[0].location, "我的手机");
  assert.equal(files[0].name, "身份证_正面.jpg");
});

test("filesFromInput: id 用路径，同名文件不会互相覆盖", () => {
  const { files } = filesFromInput([
    fakeFile("根/A/发票.pdf", 1000),
    fakeFile("根/B/发票.pdf", 2000),
  ]);
  assert.equal(files.length, 2);
  assert.notEqual(files[0].id, files[1].id);
  assert.equal(new Set(files.map((f) => f.id)).size, 2);
});

test("filesFromInput: 扩展名映射成内核认识的类型", () => {
  const { files } = filesFromInput([
    fakeFile("r/合同.pdf", 1000),
    fakeFile("r/照片.PNG", 1000),
    fakeFile("r/视频.mp4", 1000),
    fakeFile("r/未知.zzz", 1000),
  ]);
  assert.deepEqual(
    files.map((f) => f.type),
    ["pdf", "image", "video", "other"],
  );
});

test("filesFromInput: 大小为 0 的文件记为 1KB，避免显示成 0", () => {
  const { files } = filesFromInput([fakeFile("r/空.txt", 0)]);
  assert.equal(files[0].sizeKB, 1);
});

test("filesFromInput: 修改时间格式化为 YYYY-MM-DD HH:mm", () => {
  const { files } = filesFromInput([fakeFile("r/a.pdf", 10, Date.UTC(2026, 4, 19, 3, 7))]);
  assert.match(files[0].modifiedAt, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
});

test("filesFromInput: 超过上限时截断并给出 truncated 标记", () => {
  const many = Array.from({ length: MAX_FILES + 5 }, (_, i) => fakeFile(`r/f${i}.txt`, 10));
  const { files, truncated } = filesFromInput(many);
  assert.equal(files.length, MAX_FILES);
  assert.equal(truncated, true);
});

test("filesFromInput: 空输入返回空清单而不是抛错", () => {
  const { files, truncated } = filesFromInput([]);
  assert.equal(files.length, 0);
  assert.equal(truncated, false);
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
