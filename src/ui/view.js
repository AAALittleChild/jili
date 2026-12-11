/**
 * 视图层：纯字符串渲染，不碰 DOM、不依赖浏览器。
 * 这样「界面渲染成什么样」也能在 Node 里被断言，而不是只能靠肉眼看。
 */
import { classifyFile, TYPE_LABEL, LEVEL_WEIGHT } from "../core/rules.js";

const LEVEL_CLASS = { L1: "l1", L2: "l2", L3: "l3", L4: "l4" };

/** 文件名来自设备，一律视为不可信文本 */
export function escapeHtml(input) {
  return String(input ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function badge(level) {
  return `<span class="badge ${LEVEL_CLASS[level] ?? "l1"}">${escapeHtml(level)}</span>`;
}

function metaOf(file) {
  return classifyFile(file);
}

function sizeText(sizeKB) {
  const kb = Number(sizeKB) || 0;
  return kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${Math.round(kb)} KB`;
}

/**
 * 正文截断标记：只有真的发生过截断才出现。
 * 不标出来的后果是「搜不到长文档后半段」被当成检索故障。
 * @param {object} file
 * @returns {string}
 */
function truncBadge(file) {
  if (!file || !file.truncated) return "";
  return `<span class="trunc-badge" title="正文过长，只索引了前 40 页 / 2 万字，后半段搜不到">正文截断</span>`;
}

/**
 * 相似文件的「共同点」文案。
 * 只剩类型/位置这类人人皆有的词时，如实说明，而不是把「pdf」当成发现。
 * @param {{sharedTokens?:string[]}} item
 * @returns {string}
 */
export function sharedText(item) {
  const tokens = Array.isArray(item?.sharedTokens) ? item.sharedTokens : [];
  if (tokens.length > 0) return `共同词：${tokens.join("、")}`;
  return "仅类型或位置相同";
}

/**
 * 文件列表（扫描结果视图）
 * @param {object[]} files
 * @param {number} [activeIndex] 键盘选中的行，-1 表示没有
 * @param {number} [limit] 最多渲染多少行（大目录一次性渲染会卡）
 * @returns {string}
 */
export function renderFileList(files, activeIndex = -1, limit = 200) {
  const list = Array.isArray(files) ? files : [];
  if (list.length === 0) {
    return `<p class="empty">还没有文件。加载示例数据，或选择一个本地目录。</p>`;
  }

  const shown = list.slice(0, Math.max(1, limit));
  const rest = list.length - shown.length;

  const rows = shown
    .map((file, index) => {
      const meta = metaOf(file);
      const active = index === activeIndex ? " is-active" : "";
      return `<li id="file-row-${index}" class="file-row${active}" role="option" aria-selected="${index === activeIndex}" data-id="${escapeHtml(file.id)}" tabindex="0">
  ${badge(meta.level)}
  <span class="fname">${escapeHtml(file.name)}${truncBadge(file)}</span>
  <span class="fmeta">${escapeHtml(file.location ?? "")} · ${escapeHtml(sizeText(file.sizeKB))} · ${escapeHtml(file.modifiedAt ?? "")}</span>
</li>`;
    })
    .join("\n");

  const more =
    rest > 0
      ? `<p class="more-row">还有 ${rest} 个未显示<button class="chip" data-more="${shown.length}">再显示 200 个</button></p>`
      : "";

  const activeId = activeIndex >= 0 && activeIndex < shown.length ? ` aria-activedescendant="file-row-${activeIndex}"` : "";
  return `<ul class="file-list" role="listbox" aria-label="文件清单"${activeId}>\n${rows}\n</ul>\n${more}`;
}

/**
 * 检索结果卡片：名字 + 分数 + 人话理由
 * @param {object[]} results search() 的 results
 * @param {number} [activeIndex] 键盘选中的卡片，-1 表示没有
 * @returns {string}
 */
export function renderResultCards(results, activeIndex = -1) {
  const list = Array.isArray(results) ? results : [];
  if (list.length === 0) return `<p class="empty">没有命中。换个说法试试，比如「去年的发票」「大于100MB的视频」。</p>`;

  const cards = list
    .map((entry, index) => {
      const meta = entry.meta ?? metaOf(entry.file);
      const score = Number(entry.score ?? 0).toFixed(2);
      const active = index === activeIndex ? " is-active" : "";
      const tokens = entry.matchedTokens ?? [];
      return `<article id="result-${index}" class="result${active}" role="option" aria-selected="${index === activeIndex}" data-id="${escapeHtml(entry.file.id)}" tabindex="0">
  <header>
    ${badge(meta.level)}
    <h3>${highlight(entry.file.name, tokens)}${truncBadge(entry.file)}</h3>
    <span class="score" title="融合得分">${score}</span>
  </header>
  <p class="reason">${highlight(entry.reason ?? "", tokens)}</p>
</article>`;
    })
    .join("\n");

  return `<div class="result-list" role="listbox" aria-label="检索结果">\n${cards}\n</div>`;
}

/**
 * 判定证据面板：为什么是这个等级、为什么排这个位置
 * @param {object} entry
 * @param {{file:object,score:number,sharedTokens:string[]}[]} [similar] 相似文件
 * @param {{truncated?:boolean}} [options]
 * @returns {string}
 */
export function renderEvidence(entry, similar = [], options = {}) {
  if (!entry || !entry.file) return `<p class="empty">选一个结果，查看它的判定证据。</p>`;
  const meta = entry.meta ?? metaOf(entry.file);
  const parts = entry.parts ?? { lexical: 0, rule: 0, attr: 0 };
  const tokens = Array.isArray(entry.matchedTokens) ? entry.matchedTokens : [];
  const tokenHtml =
    tokens.length > 0
      ? tokens.map((t) => `<code>${escapeHtml(t)}</code>`).join(" ")
      : `<span class="muted">无直接命中词</span>`;

  return `<section class="evidence">
  <h4>判定证据 <small>${escapeHtml(entry.file.name)}</small></h4>
  <dl>
    <dt>敏感等级</dt><dd>${badge(meta.level)} ${escapeHtml(meta.rule ?? "未命中敏感规则")}</dd>
    <dt>命中词</dt><dd>${tokenHtml}</dd>
    <dt>语义标签</dt><dd>${meta.tags.length > 0 ? meta.tags.map((t) => `<code>${escapeHtml(t)}</code>`).join(" ") : `<span class="muted">无</span>`}</dd>
    <dt>分项得分</dt><dd>词法 ${parts.lexical.toFixed(2)} · 规则 ${parts.rule.toFixed(2)} · 属性 ${parts.attr.toFixed(2)}</dd>
    <dt>位置</dt><dd>${escapeHtml(entry.file.location ?? "")} · ${escapeHtml(entry.file.modifiedAt ?? "")}</dd>
  </dl>
  ${options.truncated ? `<p class="assist-hint">这份文件的正文只索引了前 40 页 / 2 万字，后半段的内容搜不到——这是能力边界，不是检索出错。</p>` : ""}
${renderSimilarBlock(similar)}
</section>`;
}

/**
 * 相似文件区块：可点，点一下切换到那个文件的证据。
 * @param {{file:object,score:number,sharedTokens:string[]}[]} similar
 * @returns {string}
 */
function renderSimilarBlock(similar) {
  const list = Array.isArray(similar) ? similar.filter((item) => item && item.file) : [];
  if (list.length === 0) return "";

  const items = list
    .map(
      (item) => `<li>
    <button class="sim-item" data-id="${escapeHtml(item.file.id)}" title="点一下看这个文件">
      <span class="sim-name">${escapeHtml(item.file.name)}</span>
      <span class="sim-score">${Number(item.score ?? 0).toFixed(2)}</span>
      <span class="sim-shared">${sharedText(item)}</span>
    </button>
  </li>`,
    )
    .join("\n");

  return `  <div class="similar">
    <h4>相似文件 <small>${list.length} 个</small></h4>
    <ul class="sim-list">
${items}
    </ul>
  </div>`;
}

/**
 * 扫描结果统计
 * @param {object[]} files
 */
export function computeStats(files) {
  const list = Array.isArray(files) ? files : [];
  const levels = { L1: 0, L2: 0, L3: 0, L4: 0 };
  const types = {};
  for (const file of list) {
    const meta = metaOf(file);
    levels[meta.level] = (levels[meta.level] ?? 0) + 1;
    const type = file.type ?? "other";
    types[type] = (types[type] ?? 0) + 1;
  }
  return { total: list.length, levels, types };
}

/**
 * 纯文本报告（导出用）
 * @param {{files:object[], results:object[], query?:string, generatedAt?:Date}} input
 * @returns {string}
 */
export function renderReport({
  files = [],
  results = [],
  query = "",
  generatedAt = new Date(),
  timeline = null,
  duplicates = null,
  similar = null,
  version = "",
}) {
  const stats = computeStats(files);
  const lines = [];
  const rule = "=".repeat(48);

  lines.push(rule);
  lines.push("  迹理 · 本地文件检索报告");
  lines.push(rule);
  lines.push("");
  lines.push(`生成时间：${generatedAt.toLocaleString("zh-CN")}`);
  lines.push(`扫描文件：${stats.total} 个`);
  lines.push(`查询：${query || "（未指定，仅统计）"}`);
  lines.push(`命中结果：${results.length} 项`);
  lines.push("");
  lines.push("-".repeat(48));
  lines.push("  一、检索结果");
  lines.push("-".repeat(48));
  if (results.length === 0) {
    lines.push("（无）");
  } else {
    results.forEach((entry, index) => {
      const meta = entry.meta ?? metaOf(entry.file);
      lines.push(`${index + 1}. ${entry.file.name}  [${meta.level}]  得分 ${Number(entry.score ?? 0).toFixed(2)}`);
      lines.push(`   理由：${entry.reason ?? ""}`);
    });
  }
  lines.push("");
  lines.push("-".repeat(48));
  lines.push("  二、敏感等级分布");
  lines.push("-".repeat(48));
  lines.push(`L4 机密 ${stats.levels.L4} · L3 敏感 ${stats.levels.L3} · L2 一般 ${stats.levels.L2} · L1 安全 ${stats.levels.L1}`);
  lines.push("");

  lines.push("-".repeat(48));
  lines.push("  三、时间分布");
  lines.push("-".repeat(48));
  const years = timeline?.years ?? [];
  if (years.length === 0) {
    lines.push("（暂无数据）");
  } else {
    years.forEach((year) => {
      lines.push(`${year.year} 年：${year.count} 个`);
    });
  }
  lines.push("");

  lines.push("-".repeat(48));
  lines.push("  四、重复文件");
  lines.push("-".repeat(48));
  if (!duplicates) {
    lines.push("（本次未检测。在页面点「查重复」后再导出，这一节才会有内容）");
  } else if ((duplicates.groups ?? []).length === 0) {
    lines.push(`已检查 ${duplicates.checkedFiles ?? 0} 个文件，未发现重复。`);
  } else {
    lines.push(`发现 ${duplicates.groups.length} 组重复，合计可回收 ${Math.round(duplicates.totalWastedKB ?? 0)} KB`);
    duplicates.groups.slice(0, 10).forEach((group, index) => {
      const names = (group.files ?? []).map((file) => file.name).join("、");
      lines.push(`  ${index + 1}. ${names}`);
    });
    if (duplicates.groups.length > 10) lines.push(`  ……另有 ${duplicates.groups.length - 10} 组`);
  }
  lines.push("");

  lines.push("-".repeat(48));
  lines.push("  五、相似文件");
  lines.push("-".repeat(48));
  if (!similar || (similar.items ?? []).length === 0) {
    lines.push("（选中某个文件后，这一节会列出内容相近的文件）");
  } else {
    lines.push(`以「${similar.target?.name ?? ""}」为参照：`);
    similar.items.forEach((item) => {
      lines.push(`  · ${item.file.name}  相似度 ${Number(item.score ?? 0).toFixed(2)}`);
      lines.push(`    ${sharedText(item)}`);
    });
  }
  lines.push("");

  lines.push("-".repeat(48));
  lines.push(version ? `  说明：本报告由端侧规则与检索生成，未上传任何文件内容。生成版本 ${version}。` : `  说明：本报告由端侧规则与检索生成，未上传任何文件内容。`);
  lines.push(rule);

  return lines.join("\n");
}

/**
 * 可独立打开的 HTML 报告：样式内联、无外部资源，断网也能看。
 * @param {{files?:object[], results?:object[], query?:string, generatedAt?:Date,
 *   timeline?:object|null, duplicates?:object|null, similar?:object|null}} input
 * @returns {string}
 */
export function renderReportHtml({
  files = [],
  results = [],
  query = "",
  generatedAt = new Date(),
  timeline = null,
  duplicates = null,
  similar = null,
  version = "",
}) {
  const stats = computeStats(files);
  const list = Array.isArray(results) ? results : [];

  const rows =
    list.length === 0
      ? `<tr><td colspan="5" class="empty-row">（无结果）</td></tr>`
      : list
          .map((entry, index) => {
            const meta = entry.meta ?? metaOf(entry.file);
            return `<tr>
  <td class="num">${index + 1}</td>
  <td class="name">${escapeHtml(entry.file.name)}</td>
  <td><span class="badge ${LEVEL_CLASS[meta.level] ?? "l1"}">${escapeHtml(meta.level)}</span></td>
  <td class="num">${Number(entry.score ?? 0).toFixed(2)}</td>
  <td class="reason">${escapeHtml(entry.reason ?? "")}</td>
</tr>`;
          })
          .join("\n");

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>迹理 · 检索报告</title>
<style>
  :root { --bg:#0b0f16; --panel:#141a24; --line:#253040; --text:#e6edf6; --muted:#8b9bb0; --accent:#4cc2ff;
          --l4:#ff5d73; --l3:#ffb84d; --l2:#66d9ef; --l1:#6ee7a8; }
  * { box-sizing: border-box; }
  body { margin:0; padding:32px clamp(16px,4vw,56px) 48px; background:var(--bg); color:var(--text);
         font:15px/1.6 "Segoe UI","PingFang SC","Microsoft YaHei",system-ui,sans-serif; }
  h1 { margin:0 0 4px; font-size:24px; letter-spacing:2px; }
  .sub { margin:0; color:var(--muted); font-size:13px; }
  .meta { margin:20px 0; padding:14px 16px; background:var(--panel); border:1px solid var(--line); border-radius:10px;
          font-size:13px; color:var(--muted); }
  .meta b { color:var(--text); }
  .stats { display:flex; flex-wrap:wrap; gap:10px; margin:0 0 20px; }
  .stat { padding:10px 16px; background:var(--panel); border:1px solid var(--line); border-radius:10px; font-size:12px; color:var(--muted); }
  .stat b { display:block; font-size:20px; color:var(--text); }
  .stat.l4 b { color:var(--l4); } .stat.l3 b { color:var(--l3); }
  .stat.l2 b { color:var(--l2); } .stat.l1 b { color:var(--l1); }
  table { width:100%; border-collapse:collapse; font-size:13px; }
  th { text-align:left; padding:8px 10px; border-bottom:1px solid var(--line); color:var(--muted); font-weight:600; }
  td { padding:10px; border-bottom:1px solid #1a2331; vertical-align:top; }
  td.num { font-variant-numeric:tabular-nums; white-space:nowrap; }
  td.name { font-weight:600; }
  td.reason { color:var(--muted); }
  .badge { display:inline-block; padding:1px 8px; border-radius:999px; font-size:11px; font-weight:700; }
  .badge.l4 { background:#3a1520; color:var(--l4); } .badge.l3 { background:#33260f; color:var(--l3); }
  .badge.l2 { background:#10303a; color:var(--l2); } .badge.l1 { background:#12301f; color:var(--l1); }
  .empty-row { color:var(--muted); text-align:center; padding:24px; }
  section { margin-top:28px; }
  section h2 { font-size:15px; margin:0 0 10px; color:var(--muted); font-weight:600; }
  .none { margin:0; color:var(--muted); font-size:13px; }
  .ok { margin:0; color:var(--l1); font-size:13px; }
  .warn { margin:0 0 10px; color:var(--l3); font-size:13px; }
  .years { display:flex; flex-wrap:wrap; gap:10px; }
  .year { padding:10px 14px; background:var(--panel); border:1px solid var(--line); border-radius:10px; }
  .year b { display:block; font-size:16px; }
  .year span { color:var(--muted); font-size:12px; }
  ul.sim { list-style:none; margin:0; padding:0; font-size:13px; }
  ul.sim li { padding:8px 0; border-bottom:1px solid #1a2331; }
  ul.sim li span { color:var(--accent); margin-left:8px; font-variant-numeric:tabular-nums; }
  ul.sim li em { display:block; color:var(--muted); font-size:12px; font-style:normal; margin-top:2px; }
  footer { margin-top:28px; color:var(--muted); font-size:12px; border-top:1px solid var(--line); padding-top:12px; }
  .print-hint { margin:16px 0 0; color:var(--muted); font-size:12px; }
  @media print {
    body { background:#fff; color:#111; padding:0; }
    h1, .sub, .meta, td, th, section h2, .year b, ul.sim li b { color:#111; }
    .meta, .stat, .year { background:#f6f7f9; border-color:#ddd; }
    .stat b { color:#111; }
    .badge { border:1px solid currentColor; }
    footer, .none, .print-hint { color:#555; }
    @page { margin: 14mm; }
  }
</style>
</head>
<body>
<h1>迹理</h1>
<p class="sub">可解释的本地文件检索 · 本报告在设备本地生成，未上传任何文件内容</p>

<div class="meta">
  查询：<b>${escapeHtml(query || "（未指定，仅统计）")}</b> ·
  生成时间：<b>${escapeHtml(generatedAt.toLocaleString("zh-CN"))}</b> ·
  扫描文件：<b>${stats.total}</b> 个 ·
  命中：<b>${list.length}</b> 项${version ? ` · 生成版本：<b>${escapeHtml(version)}</b>` : ""}
</div>

<div class="stats">
  <div class="stat"><b>${stats.total}</b>扫描文件</div>
  <div class="stat l4"><b>${stats.levels.L4}</b>L4 机密</div>
  <div class="stat l3"><b>${stats.levels.L3}</b>L3 敏感</div>
  <div class="stat l2"><b>${stats.levels.L2}</b>L2 一般</div>
  <div class="stat l1"><b>${stats.levels.L1}</b>L1 安全</div>
</div>

<table>
  <thead><tr><th>#</th><th>文件</th><th>等级</th><th>得分</th><th>判定理由</th></tr></thead>
  <tbody>
${rows}
  </tbody>
</table>

${renderReportExtrasHtml({ timeline, duplicates, similar })}

<p class="print-hint">需要 PDF 版本时，用浏览器打印（Ctrl / Cmd + P）→ 目标选「另存为 PDF」，版式已适配打印。</p>

<footer>内核：归一化 → 分词 → 同义扩展 → 规则召回 → BM25 → 属性过滤 → 融合排序。每一条结果都可追溯。</footer>
</body>
</html>`;
}

/** 报告里的附加三段：时间分布、重复文件、相似文件 */
function renderReportExtrasHtml({ timeline, duplicates, similar }) {
  const years = Array.isArray(timeline?.years) ? timeline.years : [];

  const timelineBlock =
    years.length === 0
      ? `<p class="none">（暂无数据）</p>`
      : `<div class="years">${years
          .map((year) => `<div class="year"><b>${year.year}</b><span>${year.count} 个文件</span></div>`)
          .join("")}</div>`;

  let duplicateBlock;
  if (!duplicates) {
    duplicateBlock = `<p class="none">（本次未检测。在页面点「查重复」后再导出，这一节才会有内容）</p>`;
  } else if ((duplicates.groups ?? []).length === 0) {
    duplicateBlock = `<p class="ok">已检查 ${Number(duplicates.checkedFiles ?? 0)} 个文件，未发现重复。</p>`;
  } else {
    const rows = duplicates.groups
      .slice(0, 20)
      .map(
        (group, index) => `<tr>
  <td class="num">${index + 1}</td>
  <td>${(group.files ?? []).map((file) => escapeHtml(file.name)).join("、")}</td>
  <td class="num">${Math.round(Number(group.sizeKB ?? 0))} KB</td>
</tr>`,
      )
      .join("\n");

    duplicateBlock = `<p class="warn">发现 ${duplicates.groups.length} 组重复，合计可回收 ${Math.round(
      Number(duplicates.totalWastedKB ?? 0),
    )} KB</p>
<table><thead><tr><th>#</th><th>重复文件</th><th>单个大小</th></tr></thead><tbody>
${rows}
</tbody></table>`;
  }

  const similarItems = Array.isArray(similar?.items) ? similar.items : [];
  const similarBlock =
    similarItems.length === 0
      ? `<p class="none">（选中某个文件后，这一节会列出内容相近的文件）</p>`
      : `<p class="none">以「${escapeHtml(similar.target?.name ?? "")}」为参照</p>
<ul class="sim">${similarItems
          .map(
            (item) =>
              `<li><b>${escapeHtml(item.file.name)}</b> <span>${Number(item.score ?? 0).toFixed(2)}</span>${
                `<em>${escapeHtml(sharedText(item))}</em>`
              }</li>`,
          )
          .join("")}</ul>`;

  return `<section>
  <h2>时间分布</h2>
  ${timelineBlock}
</section>

<section>
  <h2>重复文件</h2>
  ${duplicateBlock}
</section>

<section>
  <h2>相似文件</h2>
  ${similarBlock}
</section>`;
}

/**
 * 「放宽 X 会多出 N 条」的胶囊标签。
 * @param {{drop:string,label:string,extra:number}[]} alternatives
 * @returns {string}
 */
export function renderAlternatives(alternatives) {
  const list = Array.isArray(alternatives) ? alternatives.filter((item) => item && item.extra > 0) : [];
  if (list.length === 0) return "";
  const chips = list
    .map(
      (item) =>
        `<button class="chip" data-relax="${escapeHtml(item.drop)}" title="点一下，这次先不管这个条件">放宽${escapeHtml(item.label)} +${item.extra}</button>`,
    )
    .join("");
  return `<div class="assist">${chips}</div>`;
}

/**
 * 错字纠正提示：点了才改，不替用户做主。
 * @param {string|null} suggestion
 * @returns {string}
 */
export function renderCorrection(suggestion) {
  if (!suggestion) return "";
  return `<div class="assist"><span class="assist-hint">你是不是想搜：</span><button class="chip" data-correct="${escapeHtml(suggestion)}">${escapeHtml(suggestion)}</button></div>`;
}

/**
 * 意图提示：告诉用户「我把它听成了什么」，并给出依据。
 * 判错时也只是多一句提示，检索结果不受影响。
 * @param {{label:string, hits:string[], confidence:number}|null} intent
 * @returns {string}
 */
export function renderIntent(intent) {
  if (!intent || !intent.label) return "";
  const basis =
    Array.isArray(intent.hits) && intent.hits.length > 0
      ? `依据：${intent.hits.map(escapeHtml).join(" / ")}`
      : "没听到明确线索，按找文件处理";
  return `<div class="assist"><span class="assist-hint intent-chip">听懂为「${escapeHtml(intent.label)}」 · ${basis}</span></div>`;
}

/**
 * 体检结论：事实清单 + 带证据的建议。
 *
 * 刻意没有「总评分」——分数会让读者跳过依据，而这个项目的卖点恰恰是依据。
 * 每条建议给出的按钮只做「筛出这几个文件」，不对文件做任何处置。
 * @param {{facts:object[], items:object[]}|null} advice
 * @param {Set<string>|null} [activeIds] 当前正在按哪条建议筛选
 * @returns {string}
 */
export function renderAdvice(advice, activeIds) {
  const facts = Array.isArray(advice?.facts) ? advice.facts : [];
  const items = Array.isArray(advice?.items) ? advice.items : [];
  if (facts.length === 0) return "";

  const factHtml = facts
    .map(
      (fact) =>
        `<div class="fact"><span>${escapeHtml(fact.label)}</span><b>${escapeHtml(fact.value)}</b></div>`,
    )
    .join("");

  const itemHtml = items
    .map((item) => {
      const active = activeIds && item.ids.every((id) => activeIds.has(id));
      return `<li class="advice-item ${escapeHtml(item.level)}${active ? " active" : ""}">
        <p>${escapeHtml(item.text)}</p>
        <div class="advice-actions">
          <button class="chip" data-advice="${escapeHtml(JSON.stringify(item.ids))}">只看这 ${item.ids.length} 个</button>
          <span class="advice-names">${escapeHtml((item.names ?? []).join("、"))}${item.ids.length > (item.names ?? []).length ? " …" : ""}</span>
        </div>
      </li>`;
    })
    .join("");

  const clear = activeIds
    ? `<button class="chip" data-advice-clear="1">取消筛选（当前 ${activeIds.size} 个）</button>`
    : "";

  return `<h2>体检结论 <small>只列事实与依据，不给总分</small></h2>
    <div class="fact-row">${factHtml}</div>
    ${items.length > 0 ? `<ul class="advice-list">${itemHtml}</ul>` : `<p class="empty">这批文件没有需要特别提示的地方。</p>`}
    ${clear ? `<div class="advice-clear">${clear}</div>` : ""}`;
}

/**
 * 索引可视化：把倒排表里「最能区分文件」的词画成条形。
 * 讲「为什么这条排第一」时，比一张指标表更有说服力。
 * @param {{total:number, avgdl:number, vocabulary:number, frequent:object[], discriminative:object[]}|null} lexicon
 * @returns {string}
 */
export function renderLexicon(lexicon) {
  if (!lexicon || lexicon.total === 0) return "";
  const maxIdf = Math.max(...lexicon.discriminative.map((row) => row.idf), 1);

  const rows = lexicon.discriminative
    .map((row) => {
      const width = Math.max(4, Math.round((row.idf / maxIdf) * 100));
      return `<div class="lex-row">
        <span class="lex-term">${escapeHtml(row.term)}</span>
        <span class="lex-bar"><i style="width:${width}%"></i></span>
        <span class="lex-meta">${row.df} 个文件 · idf ${row.idf.toFixed(2)}</span>
      </div>`;
    })
    .join("");

  const freq = lexicon.frequent
    .slice(0, 8)
    .map((row) => `<span class="lex-chip">${escapeHtml(row.term)}<b>${row.df}</b></span>`)
    .join("");

  return `<p class="lex-head">${lexicon.total} 个文件 · 平均 ${lexicon.avgdl.toFixed(1)} 词 · 词表 ${lexicon.vocabulary} 个</p>
    <div class="lex-chips">${freq}</div>
    <div class="lex-list">${rows}</div>
    <p class="assist-hint">idf 越高，越能把这批文件区分开；只出现在 1 个文件里的词不参与排名（对区分没意义）。</p>`;
}

/**
 * 筛选条：把「只能靠查询词命中」的能力变成可点的入口。
 * 计数一律基于当前文件集，不受已选条件影响——否则点完一个就看不到别的有多少。
 * @param {object[]} files
 * @param {{levels:Set<string>, types:Set<string>, locations:Set<string>}} filters
 * @param {{levels:object, types:Map, locations:Map}} [counts] 预计算的计数（大目录下避免每次重算）
 * @returns {string}
 */
export function renderFilterBar(files, filters, counts) {
  const list = Array.isArray(files) ? files : [];
  if (list.length === 0) return "";

  const levels = { L4: 0, L3: 0, L2: 0, L1: 0 };
  const types = new Map();
  const locations = new Map();
  if (counts) {
    Object.assign(levels, counts.levels);
    for (const [key, value] of counts.types) types.set(key, value);
    for (const [key, value] of counts.locations) locations.set(key, value);
  } else {
    for (const file of list) {
      const meta = classifyFile(file);
      levels[meta.level] = (levels[meta.level] ?? 0) + 1;
      types.set(file.type, (types.get(file.type) ?? 0) + 1);
      const place = file.locationLabel || file.location || "未标注";
      locations.set(place, (locations.get(place) ?? 0) + 1);
    }
  }

  const chip = (kind, value, text, count, active) =>
    `<button type="button" class="chip filter-chip${active ? " on" : ""}" data-filter="${kind}" data-value="${escapeHtml(value)}" aria-pressed="${active ? "true" : "false"}">${escapeHtml(text)}<b>${count}</b></button>`;

  const levelChips = ["L4", "L3", "L2", "L1"]
    .filter((level) => levels[level] > 0)
    .map((level) => chip("level", level, level, levels[level], filters?.levels?.has(level)))
    .join("");

  const typeChips = [...types.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([type, count]) => chip("type", type, TYPE_LABEL[type] ?? type, count, filters?.types?.has(type)))
    .join("");

  const placeChips = [...locations.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([place, count]) => chip("location", place, place, count, filters?.locations?.has(place)))
    .join("");

  const active = filters && (filters.levels.size + filters.types.size + filters.locations.size) > 0;
  const clear = active ? `<button type="button" class="chip filter-clear" data-filter-clear="1">清除筛选</button>` : "";

  return `<div class="filter-row"><span class="filter-label">等级</span>${levelChips}</div>
    <div class="filter-row"><span class="filter-label">类型</span>${typeChips}${placeChips ? `<span class="filter-sep"></span>${placeChips}` : ""}</div>
    ${clear ? `<div class="filter-row">${clear}</div>` : ""}`;
}

/**
 * 证据面板的空态：不摆一句「点左边看看」，而是先把这批文件的画像说清楚。
 * 每一项都可点，点了等于加筛选——省掉「你要先学会怎么问」这一步。
 * @param {object[]} files
 * @param {{levels:object, total:number}|null} stats
 * @returns {string}
 */
export function renderOverview(files, stats) {
  const list = Array.isArray(files) ? files : [];
  if (list.length === 0) {
    return `<p class="empty">还没有文件。加载示例数据，或选择一个本地目录。</p>`;
  }

  const summary = stats ?? computeStats(list);
  const total = summary.total || 1;
  const bars = ["L4", "L3", "L2", "L1"]
    .map((level) => {
      const count = summary.levels?.[level] ?? 0;
      const width = Math.round((count / total) * 100);
      return `<button type="button" class="ov-bar lv-${level.toLowerCase()}" data-filter="level" data-value="${level}" title="只看 ${level} 的文件">
        <span>${level}</span>
        <span class="ov-track"><i style="width:${width}%"></i></span>
        <b>${count}</b>
      </button>`;
    })
    .join("");

  const typeCount = new Map();
  for (const file of list) typeCount.set(file.type, (typeCount.get(file.type) ?? 0) + 1);
  const topTypes = [...typeCount.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(
      ([type, count]) =>
        `<button type="button" class="chip" data-filter="type" data-value="${escapeHtml(type)}">${escapeHtml(TYPE_LABEL[type] ?? type)}<b>${count}</b></button>`,
    )
    .join("");

  const sizes = list.map((file) => Number(file.sizeKB) || 0).sort((a, b) => a - b);
  const median = sizes.length > 0 ? sizes[Math.floor(sizes.length / 2)] : 0;
  const newest = list.reduce((max, file) => {
    if (!max) return file;
    return String(file.modifiedAt ?? "") > String(max.modifiedAt ?? "") ? file : max;
  }, null);

  return `<h4>这批文件的画像 <small>共 ${summary.total} 个</small></h4>
    <div class="overview-bars">${bars}</div>
    <div class="overview-facts">
      <div><span>类型前三</span><div class="ov-chips">${topTypes}</div></div>
      <div><span>中位大小</span><b>${sizeText(median)}</b></div>
      <div><span>最近修改</span><b>${escapeHtml(newest?.modifiedAt ?? "—")}</b></div>
    </div>
    <p class="assist-hint">点左边任意一条，看它的判定依据；点上面任一项，等于按这个条件筛选。</p>`;
}

/**
 * 两个文件的对比：只看「差在哪」，不重新打分。
 * 差值按融合权重算，这样"为什么 A 在前面"能落到具体一项上。
 * @param {object} a 结果条目
 * @param {object} b 结果条目
 * @param {{lexical:number, rule:number, attr:number}} weights
 * @returns {string}
 */
export function renderCompare(a, b, weights = { lexical: 0.65, rule: 0.25, attr: 0.1 }) {
  if (!a?.file || !b?.file) return `<p class="empty">勾两条结果来对比。</p>`;

  const row = (label, left, right) => `<tr><th>${escapeHtml(label)}</th><td>${left}</td><td>${right}</td></tr>`;
  const pct = (value) => (Number(value) || 0).toFixed(2);

  const parts = ["lexical", "rule", "attr"];
  const partLabels = { lexical: "词法", rule: "规则", attr: "属性" };
  const deltaRows = parts
    .map((key) => {
      const left = Number(a.parts?.[key] ?? 0);
      const right = Number(b.parts?.[key] ?? 0);
      const diff = (left - right) * (weights[key] ?? 0);
      const sign = diff > 0 ? "+" : "";
      const cls = diff > 0 ? "up" : diff < 0 ? "down" : "";
      return `<tr><th>${partLabels[key]} × ${weights[key]}</th><td>${pct(left)}</td><td>${pct(right)}</td><td class="${cls}">${sign}${diff.toFixed(3)}</td></tr>`;
    })
    .join("");

  const metaA = a.meta ?? classifyFile(a.file);
  const metaB = b.meta ?? classifyFile(b.file);
  const gap = Number(a.score ?? 0) - Number(b.score ?? 0);

  return `<h4>对比 <small>${escapeHtml(a.file.name)} vs ${escapeHtml(b.file.name)}</small></h4>
    <table class="cmp">
      <thead><tr><th>项</th><th>左</th><th>右</th><th>差</th></tr></thead>
      <tbody>
        ${row("等级", escapeHtml(metaA.level), escapeHtml(metaB.level))}
        ${row("命中词", escapeHtml((a.matchedTokens ?? []).join("、") || "—"), escapeHtml((b.matchedTokens ?? []).join("、") || "—"))}
        ${row("大小", escapeHtml(sizeText(a.file.sizeKB)), escapeHtml(sizeText(b.file.sizeKB)))}
        ${row("修改时间", escapeHtml(a.file.modifiedAt ?? ""), escapeHtml(b.file.modifiedAt ?? ""))}
        ${deltaRows}
        ${row("总分", pct(a.score), pct(b.score))}
      </tbody>
    </table>
    <p class="assist-hint">左比右高 ${gap.toFixed(3)} 分；差值只按权重折算已有分项，不额外算新指标。</p>`;
}

/**
 * 扫描诊断：把「为什么和系统看到的数量不一样」变成可核对的事实。
 * 这里不猜原因，只给明细 + 浏览器API的已知限制，让用户自己对齐。
 * @param {object[]} files
 * @param {{source?:string, truncated?:boolean, scannedAt?:number}|null} meta
 * @param {{name:string, count:number}[]} [counts] 预计算的顶层目录计数
 * @returns {string}
 */
export function renderScanDiagnostics(files, meta, counts) {
  const list = Array.isArray(files) ? files : [];
  if (list.length === 0) return "";
  const rows = (Array.isArray(counts) ? counts : []).length
    ? counts
    : Object.entries(
        list.reduce((map, file) => {
          const name = file.location || "根目录";
          map[name] = (map[name] ?? 0) + 1;
          return map;
        }, {}),
      )
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count);

  const bars = rows
    .map(
      (row) =>
        `<div class="diag-row"><span>${escapeHtml(row.name)}</span><b>${row.count}</b></div>`,
    )
    .join("");

  const skipped = Array.isArray(meta?.skipped) ? meta.skipped : [];
  const skipHtml = skipped.length
    ? `<p class="assist-hint">有 ${skipped.length} 个条目读不了，已跳过（扫描不因此中断）：</p>
       <div class="diag-skips">${skipped
         .slice(0, 10)
         .map(
           (item) =>
             `<div class="diag-row"><span>${escapeHtml(item.path)} <small>${escapeHtml(item.kind)}</small></span><span class="diag-reason">${escapeHtml(item.message)}</span></div>`,
         )
         .join("")}</div>${skipped.length > 10 ? `<p class="assist-hint">其余 ${skipped.length - 10} 条未展开。</p>` : ""}`
    : "";

  return `<h4>扫描诊断 <small>共 ${list.length} 个文件</small></h4>
    <p class="assist-hint">来源：${escapeHtml(meta?.source ?? "本次扫描")} · 截断：${meta?.truncated ? "是（超过 5000，已停止继续读取）" : "否"}</p>
    <div class="diag-rows">${bars}</div>
    ${skipHtml}
    <p class="assist-hint">上面是迹理实际读到的顶层目录分布。若与系统资源管理器不一致，可逐目录核对；浏览器 File System Access API 只暴露它授权可见的文件，隐藏/系统项与无权限项不会出现在清单里。</p>`;
}

/**
 * 时间轴：顶部是年份选择栏，下面固定 12 个月槽位。
 *
 * 设计取舍：
 *  - 一次只看一年，避免「多个年份的月份挤在同一条底线上」看不懂
 *  - 固定 12 槽，缺数据的月份也占位，这样不同年份的形状可以横向对比
 *  - 柱高用平方根缩放：某个月有 2000 个文件时，1 个文件的月份不至于变成 0 像素
 *
 * @param {{years:object[], max:number, total:number}|null} timeline
 * @param {number} [selectedYear] 不传则用最近一年
 * @returns {string}
 */
export function renderTimeline(timeline, selectedYear) {
  const years = Array.isArray(timeline?.years) ? timeline.years : [];
  if (years.length === 0) return "";

  const latest = years[years.length - 1].year;
  const picked = years.some((year) => year.year === selectedYear) ? selectedYear : latest;
  const current = years.find((year) => year.year === picked);
  const max = Math.max(1, ...current.months.map((month) => month.count));

  const chips = years
    .map((year) => {
      const active = year.year === picked ? " is-picked" : "";
      return `<button class="tl-pick${active}" data-year-pick="${year.year}">${year.year} 年 <span class="tl-pick-count">${year.count}</span></button>`;
    })
    .join("");

  const slots = [];
  for (let month = 1; month <= 12; month += 1) {
    const data = current.months.find((item) => item.month === month);
    if (!data || data.count === 0) {
      slots.push(`<span class="tl-month is-empty" title="${picked} 年 ${month} 月 · 0 个文件">
  <span class="tl-bar" style="height:3%"></span>
  <span class="tl-label">${month}</span>
</span>`);
      continue;
    }

    // 平方根缩放：既保留大小关系，又让小数值可见
    const height = Math.max(6, Math.round(Math.sqrt(data.count / max) * 100));
    const peak = data.count === max ? " is-peak" : "";
    slots.push(`<button class="tl-month${peak}" data-month="${picked}-${String(month).padStart(2, "0")}" title="${picked} 年 ${month} 月 · ${data.count} 个文件（L4 ${data.levels.L4} / L3 ${data.levels.L3}）">
  <span class="tl-bar" style="height:${height}%"></span>
  <span class="tl-label">${month}</span>
</button>`);
  }

  return `<section class="timeline">
  <h2>时间分布 <small>共 ${Number(timeline.total) || 0} 个文件 · 点柱子按月份筛选</small></h2>
  <div class="tl-picker">${chips}</div>
  <div class="tl-chart">
    <div class="tl-months">
${slots.join("\n")}
    </div>
  </div>
  <div class="tl-foot">
    <span>${picked} 年 · ${current.count} 个文件 · 柱高按数量开方缩放</span>
    <button class="chip" data-year="${picked}">搜「${picked}年」</button>
  </div>
</section>`;
}

/**
 * 检索过程回放：每一步输入多少、剩下多少。
 * 这是「可解释」最直白的形态——不只看结果，还看它是怎么被筛出来的。
 * @param {{name:string, detail?:string, in?:number, out?:number}[]} stages
 * @returns {string}
 */
export function renderReplay(stages) {
  const list = Array.isArray(stages) ? stages.filter((stage) => stage && stage.name) : [];
  if (list.length === 0) return "";

  const rows = list
    .map((stage, index) => {
      const detail = stage.detail
        ? `<span class="rp-detail">${escapeHtml(stage.detail)}</span>`
        : "";
      const counts =
        typeof stage.in === "number" && typeof stage.out === "number"
          ? `<span class="rp-count">${stage.in} → ${stage.out}</span>`
          : "";
      return `<li class="rp-row">
  <span class="rp-step">${index + 1}</span>
  <span class="rp-name">${escapeHtml(stage.name)}</span>
  ${detail}
  ${counts}
</li>`;
    })
    .join("\n");

  return `<section class="replay">
  <h4>检索过程 <small>${list.length} 步</small></h4>
  <ol class="rp-list">
${rows}
  </ol>
</section>`;
}
export function renderDuplicates(result) {
  if (!result) return "";

  const groups = Array.isArray(result.groups) ? result.groups : [];
  const skipped = Number(result.skippedFiles) || 0;
  const skippedNote =
    skipped > 0
      ? `<p class="dup-note">有 ${skipped} 个文件无法读取内容，已跳过（不影响其余结果）。</p>`
      : "";

  if (groups.length === 0) {
    return `<section class="duplicates">
  <h2>重复文件 <small>已比对 ${Number(result.checkedFiles) || 0} 个同尺寸文件</small></h2>
  <p class="dup-empty">没有发现重复文件。</p>
  ${skippedNote}
</section>`;
  }

  const blocks = groups
    .map((group, index) => {
      const files = group.files
        .map(
          (file) =>
            `<li><span class="dup-name">${escapeHtml(file.name)}</span><span class="dup-loc">${escapeHtml(file.location ?? "")}</span></li>`,
        )
        .join("");
      return `<div class="dup-group">
  <div class="dup-head">
    <span class="dup-index">#${index + 1}</span>
    <span class="dup-waste">可回收 ${sizeText(group.wastedKB)}</span>
    <span class="dup-count">${group.files.length} 份相同内容</span>
  </div>
  <ul class="dup-files">${files}</ul>
</div>`;
    })
    .join("\n");

  return `<section class="duplicates">
  <h2>重复文件 <small>共 ${groups.length} 组 · 可回收 ${sizeText(result.totalWastedKB)}</small></h2>
  ${blocks}
  ${skippedNote}
</section>`;
}

/**
 * 「查重复」不可用时该说什么。
 * 三种情况要分开讲，否则用户会以为自己看的是示例数据。
 * @param {{source?:string, hasBlobs?:boolean, restored?:boolean}} input
 * @returns {string} 空串表示可以直接跑
 */
export function duplicateHint({ source = "", hasBlobs = false, restored = false } = {}) {
  if (hasBlobs) return "";
  if (restored) {
    return "当前是恢复的扫描结果，文件内容不会被保存（隐私优先）。请重新选择目录后再查重复。";
  }
  if (source === "示例数据") {
    return "重复检测需要文件内容：示例数据不含真实文件，请先「选择本地目录」。";
  }
  return "还没有可用的文件内容，请先选择本地目录。";
}

/** 把命中词在文本里标出来（先转义再加 <mark>，避免注入） */
export function highlight(text, tokens) {
  const escaped = escapeHtml(text ?? "");
  const list = (Array.isArray(tokens) ? tokens : [])
    .map((token) => String(token ?? "").trim())
    .filter((token) => token.length > 0)
    // 长词优先，避免「发票」把「发票抬头」切碎
    .sort((a, b) => b.length - a.length);

  if (list.length === 0) return escaped;

  const pattern = list.map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return escaped.replace(new RegExp(`(${pattern})`, "gi"), "<mark>$1</mark>");
}

/**
 * 最近搜索：点一下直接重跑，省得重打一遍。
 * @param {string[]} history
 * @returns {string}
 */
export function renderHistory(history) {
  const list = Array.isArray(history) ? history.filter((item) => typeof item === "string" && item) : [];
  if (list.length === 0) return "";

  const chips = list
    .map((query) => `<button class="chip history-chip" data-history="${escapeHtml(query)}">${escapeHtml(query)}</button>`)
    .join("");

  return `<div class="history" aria-label="最近搜索">
  <span class="history-label">最近</span>
  ${chips}
  <button class="chip history-clear" data-history-clear="1" title="清空最近搜索">清空</button>
</div>`;
}

/**
 * 服务商预设列表：点一下就把地址与模型填好。
 * @param {object[]} providers
 * @param {string} [selectedId]
 * @returns {string}
 */
export function renderProviders(providers, selectedId = "") {
  const list = Array.isArray(providers) ? providers : [];
  if (list.length === 0) {
    return `<p class="ai-empty">没有匹配的厂商，可以直接手填下面的地址与模型名。</p>`;
  }

  const items = list
    .map((provider) => {
      const picked = provider.id === selectedId ? " is-picked" : "";
      return `<button class="ai-provider${picked}" data-provider="${escapeHtml(provider.id)}" title="${escapeHtml(provider.baseUrl)}">
  <span class="ai-provider-name">${escapeHtml(provider.name)}</span>
  <span class="ai-provider-model">${escapeHtml(provider.model)}</span>
</button>`;
    })
    .join("");

  return `<div class="ai-providers">${items}</div>`;
}

export { LEVEL_WEIGHT, TYPE_LABEL };
