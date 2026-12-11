/**
 * 版本号自增测试：同日递增、跨日重置、脏值兜底。
 */
import assert from "node:assert/strict";
import { nextVersion } from "../src/core/versioning.js";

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

const day = new Date(2026, 11, 11, 10, 0, 0); // 2026-12-11

test("同一天：序号 +1", () => {
  assert.equal(nextVersion("2026.12.11-22", day), "2026.12.11-23");
});

test("换一天：从 1 重新开始", () => {
  assert.equal(nextVersion("2026.12.10-22", day), "2026.12.11-1");
});

test("日期格式补零", () => {
  const january = new Date(2027, 0, 5, 9, 0, 0);
  assert.equal(nextVersion("2026.12.11-3", january), "2027.01.05-1");
});

test("脏值也能给出合法版本，而不是崩溃", () => {
  assert.equal(nextVersion("", day), "2026.12.11-1");
  assert.equal(nextVersion(null, day), "2026.12.11-1");
  assert.equal(nextVersion("v1.0", day), "2026.12.11-1");
});

test("序号连续递增多次", () => {
  let version = "2026.12.11-1";
  for (let index = 0; index < 5; index += 1) version = nextVersion(version, day);
  assert.equal(version, "2026.12.11-6");
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
