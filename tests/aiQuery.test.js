/**
 * A 层测试：提示词只含查询、响应校验严格、合并规则清楚。
 *
 * 重点测「不该信的东西不信」：模型胡说的字段、越界的月份、非 JSON 输出，
 * 都必须被挡掉并回退到本地解析。
 */
import assert from "node:assert/strict";
import {
  buildQueryPrompt,
  parseAiResponse,
  mergeParsed,
  describeAiParsed,
} from "../src/core/aiQuery.js";
import { parseQuery } from "../src/core/text.js";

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

test("buildQueryPrompt: 只包含查询文本，不含任何文件信息", () => {
  const prompt = buildQueryPrompt("上个月的住宿发票");
  assert.ok(prompt.includes("上个月的住宿发票"), "应包含查询");
  assert.ok(prompt.includes("keywords"), "应说明字段");
  assert.ok(!prompt.includes("文件清单"), "不该夹带文件信息");
  assert.ok(!prompt.includes("/storage"), "不该夹带路径");
});

test("buildQueryPrompt: 超长查询会被截断，避免把整段文本发出去", () => {
  const prompt = buildQueryPrompt("很长".repeat(500));
  assert.ok(prompt.length < 1200, `提示词应受限，实际 ${prompt.length}`);
});

test("parseAiResponse: 正常 JSON 被接受", () => {
  const { parsed, error } = parseAiResponse('{"year":2025,"type":"pdf","keywords":["发票"]}');
  assert.equal(error, null);
  assert.equal(parsed.year, 2025);
  assert.equal(parsed.type, "pdf");
  assert.deepEqual(parsed.keywords, ["发票"]);
});

test("parseAiResponse: 去掉 ```json 包裹", () => {
  const { parsed } = parseAiResponse('```json\n{"month":11}\n```');
  assert.equal(parsed.month, 11);
});

test("parseAiResponse: 非 JSON 直接报错，不猜", () => {
  const { parsed, error } = parseAiResponse("我觉得是十月的发票");
  assert.equal(parsed, null);
  assert.ok(error.includes("JSON"));
});

test("parseAiResponse: 越界与非白名单字段被丢弃", () => {
  const { parsed } = parseAiResponse('{"month":13,"type":"exe","year":1800,"我编的字段":1}');
  assert.equal(parsed, null, "全部非法时应返回 null");
});

test("parseAiResponse: 部分合法时只保留合法字段", () => {
  const { parsed } = parseAiResponse('{"month":11,"type":"exe","minSizeKB":-5}');
  assert.equal(parsed.month, 11);
  assert.equal(parsed.type, undefined, "非法类型应被丢弃");
  assert.equal(parsed.minSizeKB, undefined, "负数应被丢弃");
});

test("mergeParsed: 模型结果覆盖本地，关键词取并集", () => {
  const base = parseQuery("发票");
  const merged = mergeParsed(base, { year: 2025, keywords: ["住宿"] });
  assert.equal(merged.year, 2025);
  assert.ok(merged.keywords.includes("发票"), "本地关键词应保留");
  assert.ok(merged.keywords.includes("住宿"), "模型关键词应加入");
});

test("mergeParsed: 模型没给结果时原样返回", () => {
  const base = parseQuery("发票");
  assert.deepEqual(mergeParsed(base, null), base);
});

test("describeAiParsed: 生成可展示的一句说明", () => {
  const text = describeAiParsed({ year: 2025, month: 11, type: "pdf", keywords: ["住宿"] });
  assert.ok(text.includes("2025 年"));
  assert.ok(text.includes("11 月"));
  assert.ok(text.includes("住宿"));
  assert.equal(describeAiParsed(null), "");
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
