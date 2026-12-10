/**
 * 键盘导航测试。
 *
 * 这类功能出 bug 的方式很固定：到底了不环绕、空列表算出 -1、
 * 从「没选中」往下按时应该落到第一项而不是第二项。
 */
import assert from "node:assert/strict";
import { nextIndex, clampIndex } from "../src/ui/keys.js";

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

test("nextIndex: 往下走一项", () => {
  assert.equal(nextIndex(0, 1, 5), 1);
  assert.equal(nextIndex(2, 1, 5), 3);
});

test("nextIndex: 到底后回到开头，到顶后回到末尾", () => {
  assert.equal(nextIndex(4, 1, 5), 0, "最后一项往下应回到第一项");
  assert.equal(nextIndex(0, -1, 5), 4, "第一项往上应回到最后一项");
});

test("nextIndex: 还没选中时，往下落到第一项、往上落到最后一项", () => {
  assert.equal(nextIndex(-1, 1, 5), 0);
  assert.equal(nextIndex(-1, -1, 5), 4);
});

test("nextIndex: 空列表返回 -1，不会返回 0 让界面以为有选中项", () => {
  assert.equal(nextIndex(-1, 1, 0), -1);
  assert.equal(nextIndex(3, 1, 0), -1);
});

test("clampIndex: 列表变短时把越界的选中项收回", () => {
  assert.equal(clampIndex(7, 3), 2, "应收到最后一项");
  assert.equal(clampIndex(1, 3), 1, "没越界就不动");
  assert.equal(clampIndex(0, 0), -1, "空列表应变成 -1");
  assert.equal(clampIndex(-1, 3), -1, "未选中保持未选中");
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
