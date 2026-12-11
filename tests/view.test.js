/**
 * 视图层测试（纯字符串渲染，不依赖 DOM 与浏览器）。
 * 这让「界面长什么样」这件事也能在 Node 里被验证，而不是只靠肉眼看。
 */
import assert from "node:assert/strict";
import {
  escapeHtml,
  renderFileList,
  renderResultCards,
  renderEvidence,
  computeStats,
  renderReport,
  renderReportHtml,
  renderAlternatives,
  renderCorrection,
  renderTimeline,
  renderDuplicates,
  duplicateHint,
  renderReplay,
} from "../src/ui/view.js";
import { SAMPLE_FILES } from "./fixtures.js";
import { search, buildTimeline, parseRules, setCustomRules, classify } from "../src/core/index.js";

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
    console.log(`    ${String(error.message).split("\n").slice(0, 3).join("\n    ")}`);
  }
}

test("escapeHtml: 尖括号与引号被转义（文件名不可信）", () => {
  assert.equal(escapeHtml('<img src=x onerror="别执行">'), "&lt;img src=x onerror=&quot;别执行&quot;&gt;");
});

test("renderFileList: 渲染文件名与敏感等级徽标", () => {
  const html = renderFileList(SAMPLE_FILES.slice(0, 3));
  assert.ok(html.includes("身份证_正面.jpg"), "应包含文件名");
  assert.ok(html.includes("L4"), "应包含等级徽标");
  assert.ok(html.includes("DCIM/相册"), "应包含来源目录，便于区分同名文件");
});

test("renderFileList: 恶意文件名不会注入标签", () => {
  const html = renderFileList([
    { id: "/x", name: "<script>alert(1)</script>.jpg", location: "Download", type: "image", sizeKB: 1, modifiedAt: "2026-01-01 00:00" },
  ]);
  assert.ok(!html.includes("<script>"), "未转义的文件名会变成真的标签");
});

test("renderResultCards: 展示理由与分数，而不是只给一个名字", () => {
  const { results } = search(SAMPLE_FILES, "身份证");
  const html = renderResultCards(results);
  assert.ok(html.includes("身份证_正面.jpg"));
  assert.ok(/0\.\d\d/.test(html) || html.includes("分"), "应展示得分");
  assert.ok(html.includes("命中"), "应展示命中理由");
});

test("renderEvidence: 列出命中的词、规则与分项得分", () => {
  const { results } = search(SAMPLE_FILES, "工资流水");
  const html = renderEvidence(results[0]);
  assert.ok(html.includes("工资"), "应列出命中词");
  assert.ok(html.includes("规则"), "应展示规则证据");
  assert.ok(html.includes("词法"), "应展示分项得分构成");
});

test("computeStats: 按等级与类型统计，总数等于文件数", () => {
  const stats = computeStats(SAMPLE_FILES);
  assert.equal(stats.total, SAMPLE_FILES.length);
  const sum = stats.levels.L1 + stats.levels.L2 + stats.levels.L3 + stats.levels.L4;
  assert.equal(sum, SAMPLE_FILES.length, "各等级之和应等于总数");
  assert.ok(stats.types.pdf > 0, "示例数据里应有 pdf");
});

test("renderReport: 纯文本报告包含标题、查询、明细与统计", () => {
  const { results } = search(SAMPLE_FILES, "身份证");
  const text = renderReport({ files: SAMPLE_FILES, results, query: "身份证" });
  assert.ok(text.includes("迹理"), "应有产品名");
  assert.ok(text.includes("身份证"), "应回显查询");
  assert.ok(text.includes("身份证_正面.jpg"), "应包含结果明细");
  assert.ok(text.includes("L4"), "应包含等级分布");
  assert.ok(!/<[a-z]/i.test(text), "报告是纯文本，不应含标签");
});

// ---------------------------------------------------------------- HTML 报告
test("renderReportHtml: 独立文档、内联样式、无外链", () => {
  const { results } = search(SAMPLE_FILES, "身份证");
  const html = renderReportHtml({ files: SAMPLE_FILES, results, query: "身份证" });
  assert.ok(html.startsWith("<!doctype html"), "必须是独立 HTML 文档");
  assert.ok(html.includes("<style>"), "样式必须内联，断网也能看");
  assert.ok(!/src="https?:|href="https?:/.test(html), "不得引用任何外部资源");
  assert.ok(html.includes("身份证_正面.jpg"), "应包含结果明细");
  assert.ok(html.includes("L4"), "应包含等级信息");
});

test("renderReportHtml: 恶意文件名被转义，不产生可执行标签", () => {
  const evil = {
    id: "/x",
    name: '<img src=x onerror="alert(1)">.pdf',
    path: "/x",
    location: "Download",
    type: "pdf",
    mime: "application/pdf",
    sizeKB: 10,
    modifiedAt: "2026-01-01 00:00",
  };
  const html = renderReportHtml({ files: [evil], results: [], query: "<script>" });
  assert.ok(!html.includes("<img src=x"), "文件名未转义");
  assert.ok(!html.includes("<script>"), "查询未转义");
});

// ---------------------------------------------------------------- 查询辅助
test("renderAlternatives: 渲染成可点的放宽建议", () => {
  const html = renderAlternatives([{ drop: "year", label: "年份 2025", extra: 1 }]);
  assert.ok(html.includes("放宽"), "应含「放宽」字样");
  assert.ok(html.includes('data-relax="year"'), "应标记要放宽的约束");
  assert.ok(html.includes("+1"), "应显示会多出几条");
});

test("renderAlternatives: 空列表或无增量时返回空串", () => {
  assert.equal(renderAlternatives([]), "");
  assert.equal(renderAlternatives(null), "");
  assert.equal(renderAlternatives([{ drop: "year", label: "x", extra: 0 }]), "");
});

test("renderCorrection: 渲染成可点的纠错建议", () => {
  const html = renderCorrection("发票");
  assert.ok(html.includes("你是不是想搜"), "应有提示语");
  assert.ok(html.includes('data-correct="发票"'), "应带上纠正后的词");
});

test("renderCorrection: 没有建议时不占位", () => {
  assert.equal(renderCorrection(null), "");
  assert.equal(renderCorrection(""), "");
});

// ---------------------------------------------------------------- 时间轴（年份选择器）
const pickYear = (timeline) => timeline.years[timeline.years.length - 1].year;

test("renderTimeline: 默认展示最近一年，并且只有 12 个槽位", () => {
  const timeline = buildTimeline(SAMPLE_FILES);
  const html = renderTimeline(timeline);

  const slots = (html.match(/class="tl-month[ "]/g) ?? []).length;
  assert.equal(slots, 12, `应固定 12 个槽位，实际 ${slots}`);
  assert.ok(html.includes("时间分布"), "应有标题");
});

test("renderTimeline: 年份选择栏列出全部年份，并标出当前年份", () => {
  const timeline = buildTimeline(SAMPLE_FILES);
  const html = renderTimeline(timeline);
  const latest = pickYear(timeline);

  for (const year of timeline.years) {
    assert.ok(html.includes(`data-year-pick="${year.year}"`), `缺少 ${year.year} 年选项`);
  }
  assert.ok(
    html.includes(`data-year-pick="${latest}"`) && html.includes("is-picked"),
    "当前年份应有选中态",
  );
});

test("renderTimeline: 指定年份时只画那一年的月份", () => {
  const timeline = buildTimeline(SAMPLE_FILES);
  const first = timeline.years[0];
  const html = renderTimeline(timeline, first.year);

  const month = String(first.months[0].month).padStart(2, "0");
  assert.ok(html.includes(`data-month="${first.year}-${month}"`), "应包含该年有数据的月份");

  for (const other of timeline.years.filter((year) => year.year !== first.year)) {
    assert.ok(!html.includes(`data-month="${other.year}-`), `不该出现 ${other.year} 年的月份`);
  }
});

test("renderTimeline: 没有文件的月份只是占位，不可点", () => {
  const html = renderTimeline(
    {
      years: [{ year: 2025, count: 1, months: [{ month: 6, count: 1, levels: { L1: 1, L2: 0, L3: 0, L4: 0 } }] }],
      max: 1,
      total: 1,
    },
    2025,
  );
  assert.equal((html.match(/is-empty/g) ?? []).length, 11, "应有 11 个空月份占位");
  assert.ok(!html.includes('data-month="2025-01"'), "空月份不该可点");
});

test("renderTimeline: 柱高用平方根缩放，1 个文件也看得见", () => {
  const html = renderTimeline(
    {
      years: [
        {
          year: 2025,
          count: 101,
          months: [
            { month: 1, count: 100, levels: { L1: 100, L2: 0, L3: 0, L4: 0 } },
            { month: 2, count: 1, levels: { L1: 1, L2: 0, L3: 0, L4: 0 } },
          ],
        },
      ],
      max: 100,
      total: 101,
    },
    2025,
  );

  const heights = [...html.matchAll(/height:\s*(\d+)%/g)].map((match) => Number(match[1]));
  assert.ok(heights.includes(100), "最大值应占满");
  assert.ok(
    heights.some((height) => height >= 6 && height < 20),
    `1 个文件的柱子应可见，实际 ${JSON.stringify(heights)}`,
  );
});

test("renderTimeline: 空数据时不渲染空壳", () => {
  assert.equal(renderTimeline({ years: [], max: 0, total: 0 }), "");
  assert.equal(renderTimeline(null), "");
});

// ---------------------------------------------------------------- 重复文件
test("renderDuplicates: 列出重复组、文件名与可回收空间", () => {
  const html = renderDuplicates({
    groups: [
      {
        hash: "abc",
        sizeKB: 2048,
        wastedKB: 2048,
        files: [
          { id: "/a/身份证.jpg", name: "身份证.jpg", location: "DCIM", sizeKB: 2048 },
          { id: "/b/身份证.jpg", name: "身份证.jpg", location: "Download", sizeKB: 2048 },
        ],
      },
    ],
    totalWastedKB: 2048,
    checkedFiles: 2,
    skippedFiles: 0,
  });

  assert.ok(html.includes("重复"), "应有标题");
  assert.ok(html.includes("身份证.jpg"), "应列出文件名");
  assert.ok(html.includes("2.0 MB") || html.includes("2048"), "应显示可回收空间");
  assert.ok(html.includes("DCIM") && html.includes("Download"), "应显示来源，便于区分同名文件");
});

test("renderDuplicates: 没有重复时给明确结论，而不是空白", () => {
  const html = renderDuplicates({ groups: [], totalWastedKB: 0, checkedFiles: 5, skippedFiles: 0 });
  assert.ok(html.includes("没有发现重复"), `实际 ${html}`);
});

test("renderDuplicates: 有文件被跳过时如实说明", () => {
  const html = renderDuplicates({ groups: [], totalWastedKB: 0, checkedFiles: 3, skippedFiles: 2 });
  assert.ok(html.includes("跳过") || html.includes("无法读取"), "应说明有文件没读成");
});

// ---------------------------------------------------------------- 重复检测提示
test("duplicateHint: 示例数据下说清「示例数据没有真实文件」", () => {
  const hint = duplicateHint({ source: "示例数据", hasBlobs: false, restored: false });
  assert.ok(hint.includes("示例数据"), `实际 ${hint}`);
});

test("duplicateHint: 恢复的扫描结果要说「内容没有被保存」，不能说成示例数据", () => {
  const hint = duplicateHint({ source: "本地目录 · 我的文件", hasBlobs: false, restored: true });
  assert.ok(hint.includes("恢复"), `应说明这是恢复的结果，实际 ${hint}`);
  assert.ok(!hint.includes("示例数据"), `不应误称示例数据，实际 ${hint}`);
  assert.ok(hint.includes("重新选择目录"), `应告诉用户下一步怎么做，实际 ${hint}`);
});

test("duplicateHint: 有文件内容时不需要提示", () => {
  assert.equal(duplicateHint({ source: "本地目录", hasBlobs: true, restored: false }), "");
});

// ---------------------------------------------------------------- 键盘选中态
test("renderResultCards: 给当前选中的卡片加高亮类", () => {
  const { results } = search(SAMPLE_FILES, "发票");
  const html = renderResultCards(results, 1);
  const cards = html.split("<article").slice(1);
  assert.ok(cards[0].includes("is-active") === false, "第一张不应高亮");
  assert.ok(cards[1].includes("is-active"), "第二张应高亮");
});

test("renderResultCards: 未选中时没有任何高亮", () => {
  const { results } = search(SAMPLE_FILES, "发票");
  assert.ok(!renderResultCards(results, -1).includes("is-active"));
  assert.ok(!renderResultCards(results).includes("is-active"));
});

test("renderFileList: 文件行也支持键盘选中态", () => {
  const html = renderFileList(SAMPLE_FILES.slice(0, 3), 2);
  const rows = html.split("<li").slice(1);
  assert.ok(rows[2].includes("is-active"), "第三行应高亮");
  assert.ok(!rows[0].includes("is-active"), "第一行不应高亮");
});

// ---------------------------------------------------------------- 相似文件
test("renderEvidence: 传入相似列表时渲染出可点的相似文件", () => {
  const { results } = search(SAMPLE_FILES, "身份证");
  const html = renderEvidence(results[0], [
    {
      file: { id: "/p/护照.jpg", name: "护照_信息页.jpg", location: "Pictures" },
      score: 0.55,
      sharedTokens: ["身份", "图片"],
    },
  ]);

  assert.ok(html.includes("相似文件"), "应有相似文件区块");
  assert.ok(html.includes("护照_信息页.jpg"), "应列出相似文件名");
  assert.ok(html.includes("0.55"), "应显示相似度");
  assert.ok(html.includes("身份"), "应说明共同命中词");
  assert.ok(html.includes('data-id="/p/护照.jpg"'), "应可点击跳转");
});

test("renderEvidence: 没有相似文件时不渲染空区块", () => {
  const { results } = search(SAMPLE_FILES, "身份证");
  assert.ok(!renderEvidence(results[0], []).includes("相似文件"));
});

// ---------------------------------------------------------------- 大目录
test("renderFileList: 文件太多时只渲染前 N 条，并提示还剩多少", () => {
  const many = Array.from({ length: 500 }, (_, i) => ({
    id: `/d/f${i}.pdf`,
    name: `f${i}.pdf`,
    path: `/d/f${i}.pdf`,
    location: "Documents",
    type: "pdf",
    mime: "application/pdf",
    sizeKB: 10,
    modifiedAt: "2026-01-01 00:00",
  }));

  const html = renderFileList(many, -1, 200);
  const rows = (html.match(/class="file-row/g) ?? []).length;
  assert.equal(rows, 200, `只应渲染 200 行，实际 ${rows}`);
  assert.ok(html.includes("还有 300"), "应说明还剩多少");
  assert.ok(html.includes('data-more="200"'), "应提供「加载更多」入口");
});

test("renderFileList: 文件不多时不出现「加载更多」", () => {
  const html = renderFileList(SAMPLE_FILES.slice(0, 3), -1, 200);
  assert.ok(!html.includes("data-more"), "不该出现多余的加载入口");
  assert.ok(!html.includes("还有"), "不该有不必要的提示");
});

test("renderFileList: 不传上限时也有默认保护", () => {
  const many = Array.from({ length: 400 }, (_, i) => ({
    id: `/d/g${i}.pdf`,
    name: `g${i}.pdf`,
    path: `/d/g${i}.pdf`,
    location: "Documents",
    type: "pdf",
    mime: "",
    sizeKB: 1,
    modifiedAt: "2026-01-01 00:00",
  }));
  const html = renderFileList(many);
  assert.ok((html.match(/class="file-row/g) ?? []).length <= 200, "默认应限制渲染行数");
});

// ---------------------------------------------------------------- 自定义规则
test("parseRules: 解析「等级 关键词」格式的规则", () => {
  const { rules, errors } = parseRules("L4 门禁卡, 工牌\nL3: 报销单 住宿");
  assert.equal(errors.length, 0, `不应有错误：${JSON.stringify(errors)}`);
  assert.equal(rules.length, 2);
  assert.deepEqual(rules[0].level, "L4");
  assert.deepEqual(rules[0].words, ["门禁卡", "工牌"]);
  assert.deepEqual(rules[1].words, ["报销单", "住宿"]);
});

test("parseRules: 空行与注释被忽略，非法等级报错", () => {
  const { rules, errors } = parseRules("\n# 这是一行注释\nL9 乱写\nL2 截图\n");
  assert.equal(rules.length, 1, "只应保留合法的一条");
  assert.equal(rules[0].level, "L2");
  assert.equal(errors.length, 1, "非法等级应报错");
  assert.ok(errors[0].includes("L9"), `错误信息应指出问题行，实际 ${errors[0]}`);
});

test("classify: 自定义规则优先于内建规则", () => {
  setCustomRules([{ level: "L4", words: ["门禁卡"] }]);
  try {
    const hit = classify("门禁卡_补办单.pdf", "/Docs/门禁卡_补办单.pdf");
    assert.equal(hit.level, "L4", "自定义规则应生效");
    assert.ok(String(hit.rule).includes("自定义"), `规则名应标明来源，实际 ${hit.rule}`);

    const normal = classify("项目周报_W27.pdf", "/Docs/周报.pdf");
    assert.equal(normal.level, "L2", "没有命中自定义规则时仍走内建规则");
  } finally {
    setCustomRules([]);
  }
});

// ---------------------------------------------------------------- 检索过程
test("renderReplay: 把每一步的候选数画出来", () => {
  const { stages } = search(SAMPLE_FILES, "去年的发票");
  const html = renderReplay(stages);

  assert.ok(html.includes("检索过程"), "应有标题");
  for (const stage of stages) {
    assert.ok(html.includes(stage.name), `缺少步骤「${stage.name}」`);
  }
  assert.ok(html.includes("14 → 5"), "应显示候选数变化");
  assert.ok(html.includes("年份 2025"), "应展示解析出的条件");
});

test("renderReplay: 没有步骤时不占位", () => {
  assert.equal(renderReplay([]), "");
  assert.equal(renderReplay(null), "");
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);