/**
 * 服务商预设测试：数据完整性 + 搜索过滤。
 *
 * 这些预设会直接填进用户的表单，所以地址错了就是把人往坑里带。
 */
import assert from "node:assert/strict";
import { PROVIDERS, filterProviders, getProvider } from "../src/core/providers.js";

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

test("至少 16 个服务商，且字段齐全", () => {
  assert.ok(PROVIDERS.length >= 16, `实际 ${PROVIDERS.length} 个`);

  for (const provider of PROVIDERS) {
    assert.ok(provider.id, "缺少 id");
    assert.ok(provider.name, `${provider.id} 缺少名称`);
    assert.ok(provider.category, `${provider.id} 缺少分类`);
    assert.ok(provider.model, `${provider.id} 缺少模型名`);
    assert.ok(/^https:\/\//.test(provider.baseUrl), `${provider.id} 的地址必须是 https`);
    assert.ok(!provider.baseUrl.endsWith("/"), `${provider.id} 的地址不该以 / 结尾`);
  }
});

test("id 不重复", () => {
  const ids = PROVIDERS.map((provider) => provider.id);
  assert.equal(new Set(ids).size, ids.length, "存在重复 id");
});

test("按中文名过滤：搜「千问」只剩通义千问", () => {
  const result = filterProviders("千问");
  assert.equal(result.length, 1);
  assert.equal(result[0].id, "dashscope");
});

test("按分类过滤：搜「海外」返回全部海外服务商", () => {
  const result = filterProviders("海外");
  assert.ok(result.length > 3, `实际 ${result.length}`);
  assert.ok(result.every((provider) => provider.category === "海外"));
});

test("按模型名过滤，大小写不敏感", () => {
  const upper = filterProviders("DEEPSEEK");
  const lower = filterProviders("deepseek");
  assert.equal(upper.length, lower.length);
  assert.ok(upper.some((provider) => provider.id === "deepseek"));
});

test("空关键词返回全部", () => {
  assert.equal(filterProviders("").length, PROVIDERS.length);
  assert.equal(filterProviders(null).length, PROVIDERS.length);
  assert.equal(filterProviders("   ").length, PROVIDERS.length);
});

test("搜不到时返回空数组，不报错", () => {
  assert.deepEqual(filterProviders("不存在的厂商"), []);
});

test("getProvider 能按 id 取到；不存在时返回 null", () => {
  assert.equal(getProvider("deepseek").model, "deepseek-chat");
  assert.equal(getProvider("nope"), null);
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
