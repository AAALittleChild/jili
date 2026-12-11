/**
 * 分批与分块哈希的测试。
 *
 * 这两个模块都在解决「数据太多」：一个防止 UI 卡死，一个防止内存爆掉。
 * 边界（空集合、整除、余数、跨块）是主要风险点。
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { planBatches } from "../src/core/batch.js";
import { hashFileStream, MAX_HASH_BYTES } from "../src/core/hash.js";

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

// ---------------------------------------------------------------- 分批
test("planBatches: 整除时批次整齐", () => {
  const plan = planBatches(400, 200);
  assert.deepEqual(plan.batches, [[0, 200], [200, 400]]);
  assert.equal(plan.limit, 400);
  assert.equal(plan.deferred, 0);
});

test("planBatches: 有余数时最后一批只到总数", () => {
  const plan = planBatches(450, 200);
  assert.deepEqual(plan.batches, [[0, 200], [200, 400], [400, 450]]);
});

test("planBatches: cap 生效，并如实报告被推迟的数量", () => {
  const plan = planBatches(3524, 200, 1500);
  assert.equal(plan.limit, 1500);
  assert.equal(plan.deferred, 2024);
  assert.equal(plan.batches[plan.batches.length - 1][1], 1500);
});

test("planBatches: 空集合不产生批次", () => {
  assert.deepEqual(planBatches(0, 200), { limit: 0, batches: [], deferred: 0 });
  assert.deepEqual(planBatches(-5, 200).batches, []);
});

test("planBatches: 非法批次大小不会死循环", () => {
  const plan = planBatches(10, 0);
  assert.equal(plan.batches.length, 10, "批次大小 0 应退化为 1");
});

// ---------------------------------------------------------------- 分块哈希
const digest = async (bytes) => new Uint8Array(crypto.createHash("sha256").update(Buffer.from(bytes)).digest());

function fakeFile(content) {
  const buf = Buffer.from(content);
  return {
    size: buf.length,
    slice(start, end) {
      // 必须精确拷贝：Node 的 Buffer 是池化分配的，
      // 直接拿 .buffer 会得到一个 64KB 的内存池，把无关字节也带进来
      const chunk = Uint8Array.from(buf.subarray(start, end));
      return { arrayBuffer: async () => chunk.buffer };
    },
  };
}

await test("hashFileStream: 同内容 → 同哈希（跨多块也一样）", async () => {
  const content = "A".repeat(50);
  const a = await hashFileStream(fakeFile(content), { digest, chunkSize: 8 });
  const b = await hashFileStream(fakeFile(content), { digest, chunkSize: 8 });
  assert.equal(a, b);
  assert.match(a, /^[0-9a-f]{64}$/, "应是 sha256 十六进制");
});

await test("hashFileStream: 不同内容 → 不同哈希", async () => {
  const a = await hashFileStream(fakeFile("hello world"), { digest, chunkSize: 4 });
  const b = await hashFileStream(fakeFile("hello worle"), { digest, chunkSize: 4 });
  assert.notEqual(a, b);
});

await test("hashFileStream: 只差一个字节也能区分（跨块边界）", async () => {
  const base = "0123456789abcdef";
  const a = await hashFileStream(fakeFile(base), { digest, chunkSize: 8 });
  const b = await hashFileStream(fakeFile("0123456789abcdeg"), { digest, chunkSize: 8 });
  assert.notEqual(a, b, "块边界附近的差异必须被发现");
});

await test("hashFileStream: 空文件也能算出稳定哈希", async () => {
  const a = await hashFileStream(fakeFile(""), { digest });
  const b = await hashFileStream(fakeFile(""), { digest });
  assert.equal(a, b);
});

await test("hashFileStream: 超大文件直接拒绝，而不是把内存吃满", async () => {
  const huge = { size: MAX_HASH_BYTES + 1, slice: () => ({ arrayBuffer: async () => new ArrayBuffer(0) }) };
  await assert.rejects(() => hashFileStream(huge, { digest }), /过大/);
});

await test("hashFileStream: 缺摘要函数时报错", async () => {
  await assert.rejects(() => hashFileStream(fakeFile("x"), {}), /摘要函数/);
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
