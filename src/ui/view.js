/**
 * 视图层：纯字符串渲染，不碰 DOM、不依赖浏览器。
 * 这样「界面渲染成什么样」也能在 Node 里被断言，而不是只能靠肉眼看。
 */
import { classify, TYPE_LABEL, LEVEL_WEIGHT } from "../core/rules.mjs";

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
  return classify(file.name ?? "", file.path ?? "");
}

function sizeText(sizeKB) {
  const kb = Number(sizeKB) || 0;
  return kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${Math.round(kb)} KB`;
}

/**
 * 文件列表（扫描结果视图）
 * @param {object[]} files
 * @returns {string}
 */
export function renderFileList(files) {
  const list = Array.isArray(files) ? files : [];
  if (list.length === 0) {
    return `<p class="empty">还没有文件。加载示例数据，或选择一个本地目录。</p>`;
  }
  const rows = list
    .map((file) => {
      const meta = metaOf(file);
      return `<li class="file-row" data-id="${escapeHtml(file.id)}" tabindex="0">
  ${badge(meta.level)}
  <span class="fname">${escapeHtml(file.name)}</span>
  <span class="fmeta">${escapeHtml(file.location ?? "")} · ${escapeHtml(sizeText(file.sizeKB))} · ${escapeHtml(file.modifiedAt ?? "")}</span>
</li>`;
    })
    .join("\n");
  return `<ul class="file-list">\n${rows}\n</ul>`;
}

/**
 * 检索结果卡片：名字 + 分数 + 人话理由
 * @param {object[]} results search() 的 results
 * @returns {string}
 */
export function renderResultCards(results) {
  const list = Array.isArray(results) ? results : [];
  if (list.length === 0) return `<p class="empty">没有命中。换个说法试试，比如「去年的发票」「大于100MB的视频」。</p>`;

  return list
    .map((entry) => {
      const meta = entry.meta ?? metaOf(entry.file);
      const score = Number(entry.score ?? 0).toFixed(2);
      return `<article class="result" data-id="${escapeHtml(entry.file.id)}" tabindex="0">
  <header>
    ${badge(meta.level)}
    <h3>${escapeHtml(entry.file.name)}</h3>
    <span class="score" title="融合得分">${score}</span>
  </header>
  <p class="reason">${escapeHtml(entry.reason ?? "")}</p>
</article>`;
    })
    .join("\n");
}

/**
 * 判定证据面板：为什么是这个等级、为什么排这个位置
 * @param {object} entry
 * @returns {string}
 */
export function renderEvidence(entry) {
  if (!entry || !entry.file) return `<p class="empty">选一个结果，查看它的判定证据。</p>`;
  const meta = entry.meta ?? metaOf(entry.file);
  const parts = entry.parts ?? { lexical: 0, rule: 0, attr: 0 };
  const tokens = Array.isArray(entry.matchedTokens) ? entry.matchedTokens : [];
  const tokenHtml =
    tokens.length > 0
      ? tokens.map((t) => `<code>${escapeHtml(t)}</code>`).join(" ")
      : `<span class="muted">无直接命中词</span>`;

  return `<section class="evidence">
  <h4>判定证据</h4>
  <dl>
    <dt>敏感等级</dt><dd>${badge(meta.level)} ${escapeHtml(meta.rule ?? "未命中敏感规则")}</dd>
    <dt>命中词</dt><dd>${tokenHtml}</dd>
    <dt>语义标签</dt><dd>${meta.tags.length > 0 ? meta.tags.map((t) => `<code>${escapeHtml(t)}</code>`).join(" ") : `<span class="muted">无</span>`}</dd>
    <dt>分项得分</dt><dd>词法 ${parts.lexical.toFixed(2)} · 规则 ${parts.rule.toFixed(2)} · 属性 ${parts.attr.toFixed(2)}</dd>
    <dt>位置</dt><dd>${escapeHtml(entry.file.location ?? "")} · ${escapeHtml(entry.file.modifiedAt ?? "")}</dd>
  </dl>
</section>`;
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
export function renderReport({ files = [], results = [], query = "", generatedAt = new Date() }) {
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
  lines.push(`  说明：本报告由端侧规则与检索生成，未上传任何文件内容。`);
  lines.push(rule);

  return lines.join("\n");
}

export { LEVEL_WEIGHT, TYPE_LABEL };
