/**
 * 内核测试 —— 零依赖，直接 `node tests/core.test.js` 跑。
 * 覆盖规格里的验收标准 1 与 2：分词 / 同义扩展 / 查询属性解析 /
 * BM25 排序 / 检索管线与解释 / 等级规则。
 */
import assert from "node:assert/strict";
import {
  normalize,
  tokenize,
  expand,
  parseQuery,
  classify,
  mapType,
  buildIndex,
  bm25Score,
  search,
} from "../src/core/index.js";
import { SAMPLE_FILES } from "./fixtures.js";

let pass = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    pass += 1;
    console.log(`✔ ${name}`);
  } catch (error) {
    failures.push({ name, message: error.message });
    console.log(`✘ ${name}`);
    console.log(`    ${String(error.message).split("\n").slice(0, 4).join("\n    ")}`);
  }
}

const YEAR = new Date().getFullYear();

// ---------------------------------------------------------------- 归一化
test("normalize: 全角字母数字转半角并小写", () => {
  assert.equal(normalize("ＡＢＣ１２３．ＰＤＦ"), "abc123.pdf");
});

test("normalize: 繁体与常见异体归一到简体", () => {
  assert.equal(normalize("發票"), "发票");
});

// ---------------------------------------------------------------- 分词
test("tokenize: 中文按词典正向最大匹配切出完整词", () => {
  const tokens = tokenize("身份证_正面.jpg");
  assert.ok(tokens.includes("身份证"), `期望含「身份证」，实际 ${JSON.stringify(tokens)}`);
});

test("tokenize: 英文与数字保留为独立 token，停用词被丢弃", () => {
  const tokens = tokenize("W27 项目周报.pdf");
  assert.ok(tokens.includes("w27"), `期望含 w27，实际 ${JSON.stringify(tokens)}`);
  assert.ok(!tokens.includes("的"), "停用词不应进入索引");
});

// ---------------------------------------------------------------- 同义扩展
test("expand: 证件扩展出身份证与护照", () => {
  const terms = expand(tokenize("证件"));
  assert.ok(terms.includes("身份证"), `期望含身份证，实际 ${JSON.stringify(terms)}`);
  assert.ok(terms.includes("护照"), `期望含护照，实际 ${JSON.stringify(terms)}`);
});

test("expand: 不再扩展已成词的原词（避免自我膨胀）", () => {
  const terms = expand(["身份证"]);
  assert.equal(terms.filter((t) => t === "身份证").length, 1);
});

// ---------------------------------------------------------------- 查询解析
test("parseQuery: 去年解析为年份硬约束与财务类别", () => {
  const q = parseQuery("去年的发票");
  assert.equal(q.year, YEAR - 1, `期望 ${YEAR - 1}，实际 ${q.year}`);
  assert.equal(q.category, "财务", `期望财务，实际 ${q.category}`);
});

test("parseQuery: 大于 10MB 的视频解析出大小与类型约束", () => {
  const q = parseQuery("大于10MB的视频");
  assert.equal(q.minSizeKB, 10240, `期望 10240，实际 ${q.minSizeKB}`);
  assert.equal(q.type, "video", `期望 video，实际 ${q.type}`);
});

test("parseQuery: 没有约束时 keywords 保留原词，year 为空", () => {
  const q = parseQuery("身份证");
  assert.equal(q.year, null);
  assert.ok(q.keywords.includes("身份证"), `实际 ${JSON.stringify(q.keywords)}`);
});

// ---------------------------------------------------------------- 分级规则
test("classify: 身份证判为 L4 并记录命中规则", () => {
  const r = classify("身份证_正面.jpg", "/DCIM/Camera/身份证_正面.jpg");
  assert.equal(r.level, "L4");
  assert.ok(r.rule, "必须给出命中规则名，供界面展示证据");
  assert.ok(r.tags.includes("身份"), `期望身份标签，实际 ${JSON.stringify(r.tags)}`);
});

test("classify: 工资流水判为 L3，周报判为 L2", () => {
  assert.equal(classify("工商银行_工资流水.pdf", "/Download/x.pdf").level, "L3");
  assert.equal(classify("项目周报_W27.pdf", "/Documents/x.pdf").level, "L2");
});

test("classify: 普通文件落到 L1 且规则为空", () => {
  const r = classify("演示视频_产品原型.mp4", "/Movies/x.mp4");
  assert.equal(r.level, "L1");
  assert.equal(r.rule, null);
});

test("mapType: 未知扩展名归入 other，大小写不敏感", () => {
  assert.equal(mapType("未知.XYZ"), "other");
  assert.equal(mapType("photo.PNG"), "image");
  assert.equal(mapType("归档.tar"), "archive");
});

// ---------------------------------------------------------------- BM25
test("bm25Score: 词频高的文档得分更高", () => {
  const index = buildIndex([
    { id: "a", tokens: ["发票", "上海", "发票", "发票"] },
    { id: "b", tokens: ["发票", "周报", "项目", "会议"] },
    { id: "c", tokens: ["录音", "会议", "纪要", "音频"] },
  ]);
  const scores = bm25Score(index, ["发票"]);
  assert.ok(scores.get("a") > scores.get("b"), "重复出现的文档应排在单次出现之前");
  assert.equal(scores.get("c") ?? 0, 0, "不含查询词的文档不应得分");
});

// ---------------------------------------------------------------- 检索管线
test("search: 查询身份证，第一名是身份证正反面照片", () => {
  const { results } = search(SAMPLE_FILES, "身份证");
  assert.ok(results.length > 0, "不应为空");
  assert.equal(results[0].file.name, "身份证_正面.jpg", `实际 ${results[0].file.name}`);
});

test("search: 去年的发票会排除其他年份的发票", () => {
  const { results } = search(SAMPLE_FILES, "去年的发票");
  const names = results.map((r) => r.file.name);
  assert.equal(
    names[0],
    `发票_北京出差_${YEAR - 1}-11.pdf`,
    `去年发票应排第一，实际 ${JSON.stringify(names)}`,
  );
  assert.ok(
    !names.includes(`发票_上海酒店_${YEAR}-06.pdf`),
    `不应包含今年发票，实际 ${JSON.stringify(names)}`,
  );
});

test("search: 每条结果都带可解释证据与分项得分", () => {
  const { results } = search(SAMPLE_FILES, "工资流水");
  const top = results[0];
  assert.ok(top.parts, "必须给出分项得分");
  assert.equal(typeof top.parts.lexical, "number");
  assert.ok(Array.isArray(top.matchedTokens) && top.matchedTokens.length > 0, "必须给出命中的词");
  assert.ok(top.reason && top.reason.length > 0, "必须给出一句人话理由");
});

test("search: 空查询返回空结果而不是全量", () => {
  assert.equal(search(SAMPLE_FILES, "   ").results.length, 0);
});

test("search: 硬约束无命中时放宽并在解释中注明", () => {
  const { results, note } = search(SAMPLE_FILES, "2020年的指紋");
  assert.ok(note && note.includes("放宽"), `期望放宽提示，实际 ${note}`);
  assert.ok(results.length > 0, "放宽后应仍有结果");
});

// ---------------------------------------------------------------- 精确性回归
// 线上截图里发现：搜「去年的发票」时，「简历」凭 L3 等级混进结果。
// 根因是 classify 的兜底逻辑把等级规则的全部标签塞给了文件。
test("classify: 仅命中等级规则的文件不应凭空获得语义标签", () => {
  const r = classify("简历_2025版.docx", "/Download/简历_2025版.docx");
  assert.equal(r.level, "L3");
  assert.deepEqual(r.tags, [], `不应凭空获得标签，实际 ${JSON.stringify(r.tags)}`);
});

test("search: 无关文件不应仅凭敏感等级混进结果", () => {
  const names = search(SAMPLE_FILES, "去年的发票").results.map((r) => r.file.name);
  assert.ok(!names.includes("简历_2025版.docx"), `实际 ${JSON.stringify(names)}`);
});

test("search: 由语义标签带入的结果，理由必须点明标签", () => {
  const { results } = search(SAMPLE_FILES, "护照");
  const byTag = results.find((r) => r.file.name === "身份证_正面.jpg");
  assert.ok(byTag, "身份证应因「身份」标签被召回");
  assert.ok(byTag.reason.includes("标签"), `理由要点明标签，实际 ${byTag.reason}`);
});

// ---------------------------------------------------------------- 汇总
console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) {
  console.log("\n失败明细：");
  for (const f of failures) console.log(`- ${f.name}: ${f.message.split("\n")[0]}`);
  process.exit(1);
}
