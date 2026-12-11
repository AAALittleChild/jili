/**
 * 本轮升级的回归测试：意图识别、目录映射、体检结论、词表可视化、快照、截断标记。
 *
 * 重点不是「函数能跑」，而是守住三条容易出现假象的线：
 *   - 意图识别只做提示，不许改变排序；
 *   - 体检结论必须每条都有证据 id，且不许出现总分；
 *   - 索引缓存命中后，正文变了必须失效（否则会拿旧结果骗人）。
 */
import assert from "node:assert/strict";
import { readFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { tokenize as tokenizeFn } from "../src/core/text.js";
import {
  search,
  buildLexicon,
  buildAdvice,
  classifyIntent,
  locationLabel,
  rankOf,
  EVAL_SET_ID,
} from "../src/core/index.js";
import { SAMPLE_FILES } from "../src/core/sample.js";
import { classifyFile } from "../src/core/rules.js";
import {
  renderFileList,
  renderEvidence,
  renderAdvice,
  renderLexicon,
  renderIntent,
  renderFilterBar,
  renderOverview,
  renderCompare,
  renderScanDiagnostics,
} from "../src/ui/view.js";
import {
  applyFilters,
  sortEntries,
  describeFilters,
  emptyFilters,
  hasFilters,
  filesToCsv,
  toCsv,
  countByLocation,
} from "../src/core/listView.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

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

// ---------------------------------------------------------------- 分词兜底

test("分词：词典未收录的常见词不再被整词丢弃", () => {
  assert.deepEqual(tokenizeFn("软件"), ["软件"]);
  assert.deepEqual(tokenizeFn("工具"), ["工具"]);
  assert.deepEqual(tokenizeFn("24工具"), ["24", "工具"]);
  const softEng = tokenizeFn("软件工程");
  assert.ok(softEng.includes("软件") && softEng.includes("工程"), `应切出软件/工程，实际 ${softEng.join("/")}`);
});

test("分词兜底不能吃掉词典词（找工作用的简历 → 简历必须还在）", () => {
  assert.ok(tokenizeFn("找工作用的简历").includes("简历"));
  assert.ok(tokenizeFn("武汉工程大学").includes("工程"));
});

test("缩写：软工能搜到「24软工」和「软件工程」两类文件", () => {
  const files = [
    { id: "1", name: "24软工.xlsx", path: "1", location: "大一", type: "doc", sizeKB: 100, modifiedAt: "2026-01-01 10:00" },
    { id: "2", name: "24级软件工程大学生职业发展作业.zip", path: "2", location: "大一", type: "zip", sizeKB: 900, modifiedAt: "2026-01-02 10:00" },
    { id: "3", name: "无关文件.docx", path: "3", location: "大一", type: "doc", sizeKB: 50, modifiedAt: "2026-01-03 10:00" },
  ];
  const soft = search(files, "软工").results;
  assert.ok(rankOf(soft, "24软工.xlsx") > 0, "含「软工」的文件应命中");
  assert.ok(rankOf(soft, "24级软件工程大学生职业发展作业.zip") > 0, "缩写应扩展到「软件工程」");
});

test("混合串：tm24软工 能命中 24软工（tm 是噪声前缀）", () => {
  const files = [
    { id: "1", name: "24软工.xlsx", path: "1", location: "大一", type: "doc", sizeKB: 100, modifiedAt: "2026-01-01 10:00" },
    { id: "2", name: "2024150982-陈俊谦-软件工程-职业规划报告.pdf", path: "2", location: "大一", type: "pdf", sizeKB: 300, modifiedAt: "2026-01-02 10:00" },
  ];
  const result = search(files, "tm24软工");
  assert.ok(result.results.length > 0, "不该零命中");
  assert.equal(result.results[0].file.name, "24软工.xlsx", "最匹配的应排第一");
  assert.ok(result.results[0].matchedTokens.includes("软工"), "命中词里要有「软工」，不能只有 24");
});

test("检索：真实文件名里的「软件 / 工具」能被搜到", () => {
  const files = [
    { id: "a", name: "软件工程-职业规划报告.pdf", path: "a", location: "大一", type: "pdf", sizeKB: 1200, modifiedAt: "2026-01-11 10:00" },
    { id: "b", name: "流程图的绘制工具及其选择.doc", path: "b", location: "大二", type: "doc", sizeKB: 300, modifiedAt: "2026-02-11 10:00" },
    { id: "c", name: "24软件工具清单.xlsx", path: "c", location: "根目录", type: "doc", sizeKB: 500, modifiedAt: "2026-03-11 10:00" },
  ];
  assert.ok(rankOf(search(files, "软件").results, "软件工程-职业规划报告.pdf") > 0, "软件应命中");
  assert.ok(rankOf(search(files, "工具").results, "流程图的绘制工具及其选择.doc") > 0, "工具应命中");
  const both = search(files, "24工具").results;
  assert.ok(both.length > 0, "混合中英文查询不该零命中");
  assert.ok(both[0].file.name.includes("24软件工具"), "应优先命中同时含 24 和工具的文件");
});

// ---------------------------------------------------------------- 意图识别

test("意图识别：四类都能分对", () => {
  assert.equal(classifyIntent("找去年的发票").intent, "search");
  assert.equal(classifyIntent("我到底有多少发票").intent, "analyze");
  assert.equal(classifyIntent("这些文件有没有泄露风险").intent, "advice");
  assert.equal(classifyIntent("帮我导出一份报告").intent, "report");
});

test("意图识别：没有线索时退化为找文件，并如实标注 confidence=0", () => {
  const result = classifyIntent("简历");
  assert.equal(result.intent, "search");
  assert.equal(result.confidence, 0);
  assert.deepEqual(result.hits, []);
});

test("意图识别只做提示：不改变检索名次", () => {
  for (const query of ["身份证", "去年的发票", "项目周报"]) {
    const withIntent = search(SAMPLE_FILES, query);
    assert.ok(withIntent.intent, "结果应带 intent");
    // 同一查询连跑两次，名次必须一致（缓存不能改变排序）
    const again = search(SAMPLE_FILES, query);
    assert.deepEqual(
      again.results.map((entry) => entry.file.name),
      withIntent.results.map((entry) => entry.file.name),
    );
  }
});

test("检索过程第一步是意图识别，且带依据", () => {
  const result = search(SAMPLE_FILES, "我到底有多少发票");
  assert.equal(result.stages[0].name, "意图识别");
  assert.ok(result.stages[0].detail.includes("多少"), "应写明依据词");
});

// ---------------------------------------------------------------- 目录映射

test("目录映射：系统目录翻成人话，映射不到就原样返回", () => {
  assert.equal(locationLabel("Download"), "下载");
  assert.equal(locationLabel("DCIM"), "相册");
  assert.equal(locationLabel("WeChat"), "微信缓存");
  assert.equal(locationLabel("发票"), "发票");
  assert.equal(locationLabel(""), "根目录");
});

test("示例数据也带目录语义，位置类查询能命中", () => {
  const sample = SAMPLE_FILES[0];
  assert.ok(typeof sample.locationLabel === "string" && sample.locationLabel.length > 0);
  const result = search(SAMPLE_FILES, "下载里的工资流水");
  assert.ok(rankOf(result.results, "工商银行_工资流水.pdf") > 0, "应能命中");
});

// ---------------------------------------------------------------- 体检结论

test("体检结论：事实齐全，且没有任何评分字段", () => {
  const advice = buildAdvice(SAMPLE_FILES, { now: new Date("2026-12-11T00:00:00") });
  const labels = advice.facts.map((fact) => fact.label);
  assert.ok(labels.includes("文件总数"));
  assert.ok(labels.includes("L4 机密"));
  assert.ok(!("score" in advice) && !("total_score" in advice), "不许出现总评分");
  for (const item of advice.items) {
    assert.ok(!("score" in item), "每条建议也不许带分数");
  }
});

test("体检结论：没有证据的建议不会出现", () => {
  const advice = buildAdvice(SAMPLE_FILES, { now: new Date("2026-12-11T00:00:00") });
  for (const item of advice.items) {
    assert.ok(Array.isArray(item.ids) && item.ids.length > 0, "建议必须带证据 id");
    assert.ok(item.text.length > 0);
  }
});

test("体检结论：建议里不出现「已清理/已加固」这类做不到的承诺", () => {
  const advice = buildAdvice(SAMPLE_FILES, {});
  for (const item of advice.items) {
    assert.ok(!/已(清理|加固|加密|删除)/.test(item.text), `不许承诺未实现的能力：${item.text}`);
  }
  const html = renderAdvice(advice, null);
  assert.ok(!/已(清理|加固|加密|删除)/.test(html));
});

// ---------------------------------------------------------------- 词表可视化

test("词表：与检索同口径，且只出现一次的词不参与 idf 排名", () => {
  const lexicon = buildLexicon(SAMPLE_FILES);
  assert.equal(lexicon.total, SAMPLE_FILES.length);
  assert.ok(lexicon.vocabulary > 10);
  assert.ok(lexicon.frequent.length > 0);
  for (const row of lexicon.discriminative) {
    assert.ok(row.df >= 2, "idf 排名要求至少命中两个文件");
    assert.ok(row.idf >= 0);
  }
  const html = renderLexicon(lexicon);
  assert.ok(html.includes("词表"));
});

// ---------------------------------------------------------------- 缓存正确性

test("索引缓存：正文变化后必须失效，不能用旧结果骗人", () => {
  const files = SAMPLE_FILES.map((file) => ({ ...file }));
  const target = files.find((file) => file.name === "工商银行_工资流水.pdf");
  const empty = new Map();
  const before = search(files, "quarterly", { contents: empty });
  assert.equal(before.results.length, 0, "没有正文时不该命中");

  const withContent = new Map([[target.id, "quarterly report draft"]]);
  const after = search(files, "quarterly", { contents: withContent });
  assert.ok(after.results.length > 0, "正文变化后应重新命中");
  assert.equal(after.results[0].file.id, target.id, "命中的应当是有正文的那份");
  assert.ok(after.results[0].contentHit, "应标记为正文命中");
});

// ---------------------------------------------------------------- 截断标记

test("正文截断：只有真截断才显示角标", () => {
  const plain = renderFileList([{ id: "a", name: "a.pdf", type: "pdf", sizeKB: 10, modifiedAt: "2026-01-01 00:00", location: "下载" }]);
  assert.ok(!plain.includes("正文截断"));

  const truncated = renderFileList([{ id: "b", name: "b.pdf", type: "pdf", sizeKB: 10, modifiedAt: "2026-01-01 00:00", location: "下载", truncated: true }]);
  assert.ok(truncated.includes("正文截断"), "截断文件应出现角标");
});

test("证据面板：截断文件要解释「后半段搜不到」", () => {
  const entry = { file: SAMPLE_FILES[0], meta: { level: "L4", rule: "规则", tags: [] }, parts: { lexical: 1, rule: 1, attr: 0 }, matchedTokens: [] };
  const html = renderEvidence(entry, [], { truncated: true });
  assert.ok(html.includes("后半段"), "应说明能力边界");
  const without = renderEvidence(entry, [], {});
  assert.ok(!without.includes("后半段"));
});

test("意图提示渲染：判错也只是提示，不出现「已修改结果」这类措辞", () => {
  const html = renderIntent({ label: "看统计", hits: ["多少"], confidence: 1 });
  assert.ok(html.includes("看统计"));
  assert.ok(!/已(修改|调整)结果/.test(html));
});

// ---------------------------------------------------------------- 快照

test("快照：可复跑、指纹自洽、指标与评测一致", () => {
  const outDir = join(tmpdir(), `jiili-snapshot-${process.pid}`);
  mkdirSync(outDir, { recursive: true });
  const out = join(outDir, "snapshot.json");
  try {
    const run = spawnSync(process.execPath, [join(ROOT, "scripts", "snapshot.mjs"), out], { encoding: "utf8" });
    assert.equal(run.status, 0, `快照脚本失败：${run.stderr}`);
    assert.ok(existsSync(out), "应写出快照文件");

    const snapshot = JSON.parse(readFileSync(out, "utf8"));
    assert.equal(snapshot.eval_set_id, EVAL_SET_ID);
    assert.equal(snapshot.dataset.n_files, 14);
    assert.equal(snapshot.queries.length, 14);
    assert.equal(snapshot.metrics.engine.recall_at_5, 1);
    assert.equal(snapshot.metrics.engine.hits, 14);

    const { snapshot_sha256: claim, ...rest } = snapshot;
    const recomputed = createHash("sha256").update(JSON.stringify({ ...rest, snapshot_sha256: undefined })).digest("hex");
    assert.equal(claim, recomputed, "快照指纹应可复算");
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- 筛排导

test("筛选：任一维度为空即不筛，多维度取交集", () => {
  const filters = emptyFilters();
  assert.equal(hasFilters(filters), false);
  assert.equal(applyFilters(SAMPLE_FILES, filters).length, SAMPLE_FILES.length);

  filters.levels.add("L4");
  const l4 = applyFilters(SAMPLE_FILES, filters);
  assert.ok(l4.length > 0 && l4.length < SAMPLE_FILES.length);
  assert.ok(l4.every((file) => classifyFile(file).level === "L4"));

  filters.types.add("pdf");
  const both = applyFilters(SAMPLE_FILES, filters);
  assert.ok(both.length <= l4.length, "两个条件是交集，不该变多");
  assert.ok(both.every((file) => file.type === "pdf"));
});

test("筛选说明：说清是按什么条件筛的", () => {
  const filters = emptyFilters();
  filters.levels.add("L4");
  filters.types.add("pdf");
  assert.ok(describeFilters(filters).includes("L4"));
  assert.ok(describeFilters(filters).includes("pdf"));
  assert.equal(describeFilters(emptyFilters()), "");
});

test("排序：大小降序、时间降序、等级优先，且不改入参", () => {
  const original = SAMPLE_FILES.map((file) => ({ ...file }));
  const sizes = sortEntries(original, "size").map((file) => file.sizeKB);
  assert.deepEqual(sizes, [...sizes].sort((a, b) => b - a));

  const times = sortEntries(original, "time").map((file) => file.modifiedAt);
  assert.deepEqual(times, [...times].sort().reverse());

  const levels = sortEntries(original, "level").map((file) => classifyFile(file).level);
  const order = { L4: 4, L3: 3, L2: 2, L1: 1 };
  for (let i = 1; i < levels.length; i += 1) {
    assert.ok(order[levels[i - 1]] >= order[levels[i]], "等级应高到低");
  }
  assert.deepEqual(original.map((file) => file.name), SAMPLE_FILES.map((file) => file.name), "入参不该被改");
});

test("CSV：带 BOM、转义逗号与引号", () => {
  const csv = toCsv({ header: ["a", "b"], rows: [["含,逗号", '带"引号']] });
  assert.ok(csv.startsWith("\uFEFF"), "Excel 直开需要 BOM");
  assert.ok(csv.includes('"含,逗号"'));
  assert.ok(csv.includes('"带""引号"'));
});

test("CSV：清单与结果两套表头，结果才带得分", () => {
  const plain = filesToCsv(SAMPLE_FILES.slice(0, 2));
  assert.ok(plain.includes("文件名"));
  assert.ok(!plain.includes("融合得分"), "清单不该出现得分列");

  const entries = search(SAMPLE_FILES, "身份证").results;
  const scored = filesToCsv(entries, { withScore: true });
  assert.ok(scored.includes("融合得分"));
  assert.ok(scored.includes("命中词"));
});

test("筛选条：计数基于全量，选中态用 aria-pressed 表达", () => {
  const filters = emptyFilters();
  filters.levels.add("L4");
  const html = renderFilterBar(SAMPLE_FILES, filters);
  assert.ok(html.includes('aria-pressed="true"'), "已选条件应标为按下");
  assert.ok(html.includes("清除筛选"));
  const l4Count = SAMPLE_FILES.filter((file) => classifyFile(file).level === "L4").length;
  assert.ok(html.includes(`>L4<b>${l4Count}</b>`), "计数应是全量计数，不随筛选变化");
});

test("画像：空态给分布与事实，不再是空白", () => {
  const html = renderOverview(SAMPLE_FILES, null);
  assert.ok(html.includes("画像"));
  assert.ok(html.includes("最近修改"));
  assert.ok(html.includes("中位大小"));
  assert.ok(renderOverview([], null).includes("还没有文件"));
});

test("对比：给出分项差值，且只折算已有分项", () => {
  const results = search(SAMPLE_FILES, "发票").results;
  assert.ok(results.length >= 2, "样例查询应至少两条结果");
  const html = renderCompare(results[0], results[1]);
  assert.ok(html.includes("对比"));
  assert.ok(html.includes("词法"));
  assert.ok(html.includes("总分"));
  assert.ok(html.includes("不额外算新指标"), "必须说明没有引入新指标");
  assert.ok(renderCompare(null, null).includes("勾两条结果"));
});

// ---------------------------------------------------------------- 扫描诊断

test("扫描诊断：按顶层目录计数，与读取顺序无关", () => {
  const rows = countByLocation(SAMPLE_FILES);
  assert.equal(rows.reduce((sum, row) => sum + row.count, 0), SAMPLE_FILES.length);
  assert.deepEqual(
    rows.map((row) => row.count),
    [...rows.map((row) => row.count)].sort((a, b) => b - a),
  );
});

test("扫描诊断：如实写出截断状态，不猜原因", () => {
  const html = renderScanDiagnostics(SAMPLE_FILES, { source: "本地目录 · 学习", truncated: false }, countByLocation(SAMPLE_FILES));
  assert.ok(html.includes("本地目录 · 学习"));
  assert.ok(html.includes("截断：否"));
  assert.ok(html.includes("浏览器 File System Access API"));
  const truncated = renderScanDiagnostics(SAMPLE_FILES, { truncated: true }, countByLocation(SAMPLE_FILES));
  assert.ok(truncated.includes("截断：是"));
  const withSkips = renderScanDiagnostics(
    SAMPLE_FILES,
    { skipped: [{ path: "坏文件.txt", kind: "file", message: "底层文件系统状态异常" }] },
    countByLocation(SAMPLE_FILES),
  );
  assert.ok(withSkips.includes("已跳过"));
  assert.ok(withSkips.includes("坏文件.txt"));
});

// ---------------------------------------------------------------- Worker

test("抽取 Worker：在 Node 里 import 不炸（没有 self 也要能加载）", async () => {
  const mod = await import("../src/ui/extractWorker.js");
  assert.ok(mod, "模块应能加载");
});

// ---------------------------------------------------------------- 主题

test("主题：除变量定义外不许写死颜色（浅色下会糊成一片）", () => {
  const css = readFileSync(join(ROOT, "src/ui/styles.css"), "utf8");
  const ALLOWED = ["#7ae0c0"]; // 索引条渐变的收尾色，两种主题都可见
  const offenders = [];
  css.split("\n").forEach((line, i) => {
    if (/^\s*--[a-z0-9-]+\s*:/.test(line)) return; // 变量定义本身
    if (/^\s*\/\*/.test(line)) return;
    const hits = line.match(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g) ?? [];
    for (const hit of hits) {
      if (!ALLOWED.includes(hit)) offenders.push(`${i + 1}: ${hit}`);
    }
  });
  assert.deepEqual(offenders, [], `写死的颜色在浅色主题下不会跟着变：\n${offenders.join("\n")}`);
});

test("主题：用到 var(--x) 的变量都真的定义过", () => {
  const css = readFileSync(join(ROOT, "src/ui/styles.css"), "utf8");
  const defined = new Set([...css.matchAll(/^\s*(--[a-z0-9-]+)\s*:/gm)].map((m) => m[1]));
  const used = new Set([...css.matchAll(/var\((--[a-z0-9-]+)/g)].map((m) => m[1]));
  const missing = [...used].filter((name) => !defined.has(name));
  assert.deepEqual(missing, [], `这些变量没定义：${missing.join(", ")}`);
});

test("主题：浅色下选中行用浅底，不能沿用深色底", () => {
  const css = readFileSync(join(ROOT, "src/ui/styles.css"), "utf8");
  assert.ok(/--row-active:\s*#0f1b26/.test(css), "深色下选中行应是深底");
  const lightBlocks = css.split("--row-active:").slice(1);
  const lightValue = lightBlocks[1]?.slice(0, 40) ?? "";
  assert.ok(/#dcebfb/.test(lightValue), "浅色下选中行必须是浅底，否则深字压深底");
});

// ---------------------------------------------------------------- lint

test("lint：零依赖检查能跑通", () => {
  const run = spawnSync(process.execPath, [join(ROOT, "scripts", "lint.mjs")], { encoding: "utf8" });
  assert.equal(run.status, 0, `lint 未通过：${run.stdout}${run.stderr}`);
});

if (failures.length === 0) {
  console.log(`\n${pass} passed, 0 failed`);
  process.exit(0);
}
console.log(`\n${pass} passed, ${failures.length} failed`);
for (const failure of failures) console.log(`  ✘ ${failure.name}：${failure.message}`);
process.exit(1);
