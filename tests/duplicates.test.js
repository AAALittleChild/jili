/**
 * 重复文件检测测试。
 *
 * 这块的风险不在算法，而在「误报」：把两份不同的文件说成重复，
 * 用户真的去删了就是事故。所以测试重点盯着「不该合并的绝不合并」。
 */
import assert from "node:assert/strict";
import { findDuplicates } from "../src/core/duplicates.js";

let pass = 0;
const failures = [];
async function test(name, fn) {
  try {
    await fn();
    pass += 1;
    console.log(`✔ ${name}`);
  } catch (error) {
    failures.push({ name, message: error.message });
    console.log(`✘ ${name}\n    ${String(error.message).split("\n")[0]}`);
  }
}

const file = (id, sizeKB, name = `${id}.pdf`) => ({
  id,
  name,
  path: `/${name}`,
  location: "Download",
  type: "pdf",
  mime: "application/pdf",
  sizeKB,
  modifiedAt: "2026-01-01 00:00",
});

/** 内容哈希 = 名字里的 content 标记，方便断言 */
const hashFromName = (f) => f.name.split("-").pop().replace(".pdf", "");

await test("同大小同内容 → 归为一组，并算出可回收空间", async () => {
  const files = [file("a", 100, "a-x.pdf"), file("b", 100, "b-x.pdf"), file("c", 100, "c-y.pdf")];
  const result = await findDuplicates(files, hashFromName);

  assert.equal(result.groups.length, 1, `应只有一组，实际 ${JSON.stringify(result.groups)}`);
  assert.equal(result.groups[0].files.length, 2);
  assert.equal(result.groups[0].sizeKB, 100);
  assert.equal(result.groups[0].wastedKB, 100, "多出来的那一份就是浪费");
  assert.equal(result.totalWastedKB, 100);
});

await test("同大小但内容不同 → 不能算重复", async () => {
  const files = [file("a", 100, "a-x.pdf"), file("b", 100, "b-y.pdf")];
  const result = await findDuplicates(files, hashFromName);
  assert.equal(result.groups.length, 0, "不同内容绝不能被合并");
  assert.equal(result.totalWastedKB, 0);
});

await test("大小不同 → 直接跳过，连哈希都不算", async () => {
  let hashed = 0;
  const files = [file("a", 100, "a-x.pdf"), file("b", 200, "b-x.pdf")];
  const result = await findDuplicates(files, (f) => {
    hashed += 1;
    return hashFromName(f);
  });
  assert.equal(result.groups.length, 0);
  assert.equal(hashed, 0, "大小不同时不该浪费哈希计算");
});

await test("三份相同 → 浪费的是两份的体积", async () => {
  const files = [file("a", 50, "a-k.pdf"), file("b", 50, "b-k.pdf"), file("c", 50, "c-k.pdf")];
  const result = await findDuplicates(files, hashFromName);
  assert.equal(result.groups[0].files.length, 3);
  assert.equal(result.groups[0].wastedKB, 100);
});

await test("某个文件读不了（哈希抛错）→ 跳过它，其余照常分组", async () => {
  const files = [file("a", 100, "a-x.pdf"), file("bad", 100, "bad-x.pdf"), file("c", 100, "c-x.pdf")];
  const result = await findDuplicates(files, (f) => {
    if (f.id === "bad") throw new Error("权限不足");
    return hashFromName(f);
  });

  assert.equal(result.groups.length, 1, "剩余两份仍应成组");
  assert.equal(result.groups[0].files.length, 2);
  assert.equal(result.skippedFiles, 1, "应如实统计跳过的文件");
});

await test("空输入与 null → 返回空结果，不抛错", async () => {
  for (const input of [[], null, undefined]) {
    const result = await findDuplicates(input, hashFromName);
    assert.deepEqual(result, { groups: [], totalWastedKB: 0, checkedFiles: 0, skippedFiles: 0 });
  }
});

await test("小于 minSizeKB 的文件不参与（避免误判空文件）", async () => {
  const files = [file("a", 0, "a-x.pdf"), file("b", 0, "b-x.pdf")];
  const result = await findDuplicates(files, hashFromName, { minSizeKB: 1 });
  assert.equal(result.groups.length, 0);
  assert.equal(result.checkedFiles, 0);
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
