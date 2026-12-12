/**
 * 界面装配：只负责「读事件 → 调内核 → 用 view 渲染」。
 * 没有框架，没有构建步骤，浏览器直接跑 ES 模块。
 */
import {
  search,
  suggestCorrection,
  buildTimeline,
  buildLexicon,
  applyFilters,
  sortEntries,
  describeFilters,
  emptyFilters,
  hasFilters,
  filesToCsv,
  countByLocation,
  findDuplicates,
  findSimilar,
  buildAdvice,
  parseRules,
  setCustomRules,
  extractTextFromBytes,
  buildQueryPrompt,
  parseAiResponse,
  describeAiParsed,
  filterProviders,
  getProvider,
  planBatches,
  hashFileStream,
  detectInAppBrowser,
  addHistory,
  normalizeHistory,
} from "../core/index.js";
import { SAMPLE_FILES } from "../core/sample.js";
import { classify, classifyFile } from "../core/rules.js";
import { WEIGHTS } from "../core/search.js";
import {
  renderFileList,
  escapeHtml,
  renderResultCards,
  renderEvidence,
  computeStats,
  renderReportHtml,
  renderAlternatives,
  renderCorrection,
  renderIntent,
  renderTimeline,
  renderDuplicates,
  renderAdvice,
  renderLexicon,
  renderFilterBar,
  renderOverview,
  renderCompare,
  renderScanDiagnostics,
  duplicateHint,
  renderReplay,
  renderProviders,
  renderHistory,
} from "./view.js";
import { pickDirectory, supportsDirectoryPicker, filesFromInput, isMobileBrowser } from "./adapters.js";
import { extractPdfFromBrowser } from "./pdfjs.js";
import { hasNative, scanDevice, pickTree, toRecords, lazyBlob, hasOcr, isImageName, ocrImage } from "./native.js";
import { nextIndex, clampIndex } from "./keys.js";
import { VERSION } from "../version.js";
import { diffScans, toSnapshot, loadSnapshot, saveSnapshot } from "./persist.js";
import { writeTokensForFiles, loadIndexRecords, clearIndexRecords } from "./indexDb.js";
import { recordsToTokenMap } from "../core/indexStore.js";
import { tokenize } from "../core/text.js";

const state = {
  files: SAMPLE_FILES,
  source: "示例数据",
  query: "",
  result: null,
  selected: null,
  // 错字纠正建议（点了才生效）
  suggestion: null,
  // 扫描时保留下来的 File 句柄，只在内存里，用于内容哈希；不落盘、不上传
  blobs: new Map(),
  // 键盘选中的行/卡片下标，-1 表示没有
  activeIndex: -1,
  // 文件列表一次渲染多少行（大目录分页，避免一次塞几千个 DOM 节点）
  listLimit: 200,
  // 时间轴当前查看的年份（null 表示自动选最近一年）
  timelineYear: null,
  // 体检结论里「只看这几个文件」的筛选集（null 表示不筛）
  adviceFilter: null,
  // 视图筛选（等级 / 类型 / 位置），只影响呈现，不影响检索打分
  filters: emptyFilters(),
  // 排序方式：score / size / time / level / name
  sort: "score",
  // 对比槽位：最多两个文件 id
  compare: [],
  // 扫描时被跳过的条目（权限/云盘占位/文件系统异常），如实展示
  scanSkipped: [],
  // 新 SW 接管后只自动刷新一次，避免循环
  swReloaded: false,
  // 持久化的词表（id → tokens）：重启后靠它直接搜，不必重抽
  contentTokens: null,
  // 词表索引统计，供提示与清空使用
  indexCounts: { total: 0, stale: 0, orphan: 0 },
  // 是否展开「检索过程」
  showReplay: false,
  // 文件 id → 正文（只在内存里，不落盘、不上传）
  contents: new Map(),
  // 已处理过的文件 id：支持断点续抽，不必每次从头发读
  contentDone: new Set(),
  // 报告要复用的一次计算结果（避免导出时重复跑）
  timeline: null,
  duplicates: null,
  similar: null,
  // 智能解析配置与最近一次的解析说明（默认值内联，避免和常量声明顺序耦合）
  ai: { baseUrl: "", model: "", apiKey: "", enabled: false },
  aiNote: "",
  // 当前选中的服务商预设（只影响界面高亮）
  aiProvider: null,
  // 最近搜索（存在本机）
  history: [],
  // 上一次「真正扫描出来」的清单，用来算增量（示例数据不算扫描基线）
  scanBase: null,
};

const $ = (id) => document.getElementById(id);

function setNote(message) {
  const el = $("note");
  if (!message) {
    el.hidden = true;
    el.textContent = "";
    return;
  }
  el.hidden = false;
  el.textContent = message;
}

function renderStats(stats) {
  if (!stats) return;
  $("stats").innerHTML = `
    <div class="stat"><b>${stats.total}</b><span>扫描文件</span></div>
    <div class="stat l4"><b>${stats.levels.L4}</b><span>L4 机密</span></div>
    <div class="stat l3"><b>${stats.levels.L3}</b><span>L3 敏感</span></div>
    <div class="stat l2"><b>${stats.levels.L2}</b><span>L2 一般</span></div>
    <div class="stat l1"><b>${stats.levels.L1}</b><span>L1 安全</span></div>`;
}

/**
 * 视图层流水线：先筛后排。只改「显示哪些、按什么顺序」，不改检索得分。
 * 清单的默认顺序保持扫描顺序，只有用户主动改排序才动。
 */
function viewEntries(entries, { isResult = false } = {}) {
  const filtered = applyFilters(entries, state.filters);
  if (state.sort === "score" && !isResult) return filtered;
  return sortEntries(filtered, state.sort);
}

function filterNote(before, after) {
  if (before === after && !hasFilters(state.filters)) return "";
  const label = describeFilters(state.filters);
  return `已按${label || "筛选条件"}过滤：显示 ${after} / ${before} 条`;
}

function currentScope() {
  if (state.adviceFilter && state.files.length > 0) {
    return state.files.filter((file) => state.adviceFilter.has(file.id));
  }
  return state.files;
}

function renderPanes() {
  if (state.result) {
    const { results, note } = state.result;
    const shown = viewEntries(results, { isResult: true });
    const counter =
      shown.length === results.length ? `${shown.length} 项` : `${shown.length} / ${results.length} 项`;
    $("list").innerHTML = `<h2>检索结果 <small>${counter}</small></h2>${
      shown.length === 0 && hasFilters(state.filters)
        ? `<p class="empty">筛选后没有剩余结果。<button type="button" class="chip" data-filter-clear="1">清除筛选</button></p>`
        : renderResultCards(shown, state.activeIndex)
    }`;
    const fnote = filterNote(results.length, shown.length);
    if (fnote) $("list").insertAdjacentHTML("beforeend", `<p class="note inline">${fnote}</p>`);
    if (note) {
      $("list").insertAdjacentHTML("beforeend", `<p class="note inline">${note}</p>`);
    }
  } else {
    const scope = currentScope();
    const shown = viewEntries(scope);
    const title = state.adviceFilter ? "按体检建议筛选" : "文件清单";
    const counter = shown.length === scope.length ? `${shown.length} 个` : `${shown.length} / ${scope.length} 个`;
    $("list").innerHTML = `<h2>${title} <small>${counter}</small></h2>${renderFileList(shown, state.activeIndex, state.listLimit)}`;
    const fnote = filterNote(scope.length, shown.length);
    if (fnote) $("list").insertAdjacentHTML("beforeend", `<p class="note inline">${fnote}</p>`);
  }

  if (state.selected) {
    const similar = findSimilar(state.files, state.selected.file, { limit: 5, contents: state.contents });
    // 报告要用的「相似文件」：记下参照文件与结果
    state.similar = {
      target: state.selected.file,
      items: Array.isArray(similar) ? similar : (similar.items ?? []),
    };
    const slot = state.compare.length;
    const compareBar = `<div class="cmp-actions">
      <button type="button" class="chip" data-compare="${escapeHtml(state.selected.file.id)}">加入对比（${slot}/2）</button>
      ${slot > 0 ? `<button type="button" class="chip" data-compare-clear="1">清空对比</button>` : ""}
    </div>`;
    $("evidence").innerHTML =
      renderEvidence(state.selected, similar, {
        truncated: Boolean(state.truncatedIds?.has?.(state.selected.file.id)) || Boolean(state.selected.file.truncated),
      }) + compareBar;
    // 窄屏：列表与证据是竖着排的，点了文件却看不到证据——主动滚过去
    const narrow = globalThis.matchMedia?.("(max-width: 700px)")?.matches;
    if (narrow) $("evidence")?.scrollIntoView?.({ block: "start", behavior: "smooth" });
  } else {
    // 对比填满两个槽位时，证据面板优先展示对比；否则显示这批文件的画像
    $("evidence").innerHTML =
      state.compare.length === 2
        ? `${renderCompare(state.compare[0].entry, state.compare[1].entry, WEIGHTS)}
           <div class="cmp-actions"><button type="button" class="chip" data-compare-clear="1">清空对比</button></div>`
        : renderOverview(state.files, computeStats(state.files));
  }
}

/**
 * 派生数据缓存：时间轴 / 体检结论 / 词表只跟文件集有关，与查询无关。
 * 之前每次 render 都全量重算——搜一个字就重算三遍，纯浪费。
 */
let derivedCache = null;

/**
 * 筛选条计数：只跟文件集有关，跟着 derived 一起缓存。
 * 大目录下每次输入都重算分类，会把「边打边搜」拖成幻灯片。
 */
function countForFilters(files) {
  const levels = { L4: 0, L3: 0, L2: 0, L1: 0 };
  const types = new Map();
  const locations = new Map();
  for (const file of files) {
    const meta = classifyFile(file);
    levels[meta.level] = (levels[meta.level] ?? 0) + 1;
    types.set(file.type, (types.get(file.type) ?? 0) + 1);
    const place = file.locationLabel || file.location || "未标注";
    locations.set(place, (locations.get(place) ?? 0) + 1);
  }
  return { levels, types, locations };
}

function derived() {
  if (!derivedCache || derivedCache.filesRef !== state.files) {
    derivedCache = {
      filesRef: state.files,
      stats: computeStats(state.files),
      timeline: buildTimeline(state.files),
      advice: state.files.length > 0 ? buildAdvice(state.files) : null,
      lexicon: state.files.length > 0 ? buildLexicon(state.files) : null,
      filterCounts: countForFilters(state.files),
      locationCounts: countByLocation(state.files),
    };
  }
  return derivedCache;
}

function render() {
  const view = derived();
  renderStats(view.stats);
  renderPanes();
  const filterSlot = $("filters");
  if (filterSlot) filterSlot.innerHTML = renderFilterBar(state.files, state.filters, view.filterCounts);
  const adviceSlot = $("advice");
  if (adviceSlot) {
    state.advice = view.advice;
    adviceSlot.innerHTML = view.advice ? renderAdvice(view.advice, state.adviceFilter) : "";
  }
  const lexiconSlot = $("lexicon-body");
  if (lexiconSlot) {
    state.lexicon = view.lexicon;
    lexiconSlot.innerHTML = view.lexicon ? renderLexicon(view.lexicon) : "";
  }
  const diagSlot = $("scan-diag-body");
  if (diagSlot) {
    diagSlot.innerHTML = renderScanDiagnostics(state.files, { ...state, skipped: state.scanSkipped }, view.locationCounts);
  }
  const timelineSlot = $("timeline");
  if (timelineSlot) {
    const timeline = view.timeline;
    state.timeline = timeline;
    const years = Array.isArray(timeline.years) ? timeline.years : [];
    const fallback = years.length > 0 ? years[years.length - 1].year : null;
    // 选中的年份在新数据里不存在时，回落到最近一年
    if (!years.some((year) => year.year === state.timelineYear)) state.timelineYear = fallback;
    timelineSlot.innerHTML = renderTimeline(timeline, state.timelineYear ?? fallback ?? undefined);
  }
  $("source-pill").textContent = state.source;
  const versionSlot = $("version");
  if (versionSlot) versionSlot.textContent = `v${VERSION}`;
  $("engine-state").textContent =
    state.files.length > 0 ? `本地索引已就绪 · ${state.files.length} 个文件` : "本地索引为空";
}

function toEntry(file) {
  return { file, meta: classify(file.name, file.path), parts: { lexical: 0, rule: 0, attr: 0 }, matchedTokens: [], reason: "" };
}

const THEME_KEY = "jiili-theme";

/** 读本机记住的主题；读不到就交给系统偏好（CSS 里的 prefers-color-scheme 兜底） */
function readTheme() {
  try {
    const saved = globalThis.localStorage?.getItem(THEME_KEY);
    return saved === "light" || saved === "dark" ? saved : "auto";
  } catch {
    return "auto";
  }
}

function writeTheme(mode) {
  try {
    globalThis.localStorage?.setItem(THEME_KEY, mode);
  } catch {
    // 本机禁用存储时忽略：主题只是显示偏好，不该影响功能
  }
}

/**
 * auto 表示「不写 data-theme」，让 CSS 的系统偏好分支生效。
 * 图标显示的是「点下去会变成什么」：当前浅色 → 月亮；当前深色 → 太阳。
 */
function isLightTheme(mode) {
  if (mode === "light") return true;
  if (mode === "dark") return false;
  return globalThis.matchMedia?.("(prefers-color-scheme: light)")?.matches ?? false;
}

function applyTheme(mode) {
  const root = document.documentElement;
  if (root?.dataset) {
    if (mode === "auto") delete root.dataset.theme;
    else root.dataset.theme = mode;
  }
  const button = $("btn-theme");
  if (!button) return;
  const light = isLightTheme(mode);
  const target = light ? "dark" : "light";
  if (button.dataset) button.dataset.target = target;
  const label = light ? "切换到深色" : "切换到浅色";
  button.setAttribute?.("aria-label", label);
  button.setAttribute?.("title", label);
  button.setAttribute?.("aria-pressed", light ? "true" : "false");
}

/** 渲染「检索过程」：只在用户主动展开且有结果时出现 */
function renderReplayPanel() {
  const slot = $("replay");
  if (!slot) return;
  slot.innerHTML =
    state.showReplay && state.result ? renderReplay(state.result.stages) : "";
}

/** 渲染搜索框下方的辅助提示：纠错建议 + AI 解析说明 + 「放宽 X」胶囊 */
function renderAssist() {
  const slot = $("assist");
  if (!slot) return;
  const correction = renderCorrection(state.suggestion);
  const aiNote = state.aiNote ? `<p class="assist-hint ai-chip">${state.aiNote}</p>` : "";
  const intent = state.result ? renderIntent(state.result.intent) : "";
  const alternatives = state.result ? renderAlternatives(state.result.alternatives) : "";
  slot.innerHTML = `${correction}${intent}${aiNote}${alternatives}`;
}

/** 是否具备调用条件：开关打开 + 地址与 Key 都填了 */
function aiReady() {
  const config = state.ai ?? DEFAULT_AI;
  return Boolean(config.enabled && config.baseUrl && config.apiKey);
}

/**
 * 请求模型把查询翻译成条件。**只发送 query 文本。**
 * @param {string} query
 * @returns {Promise<object>}
 */
async function requestAiParse(query) {
  const config = state.ai;
  const url = `${String(config.baseUrl).replace(/\/+$/, "")}/chat/completions`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      temperature: 0,
      max_tokens: 200,
      messages: [{ role: "user", content: buildQueryPrompt(query) }],
    }),
  });

  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const payload = await response.json();
  const content = payload?.choices?.[0]?.message?.content ?? "";
  const { parsed, error } = parseAiResponse(content);
  if (!parsed) throw new Error(error ?? "解析失败");
  return parsed;
}

/**
 * 复制用的摘要：纯文本、只写已经算出来的事实，不新增任何数字。
 * 贴进文档/聊天时，别人看到的第一句就是「有没有上传」——这是项目主张，值得每次都讲。
 */
function buildSummaryText() {
  const stats = computeStats(state.files);
  const lines = [`迹理检索摘要 · v${VERSION}`];
  lines.push(`范围：${stats.total} 个文件（L4 ${stats.levels.L4} · L3 ${stats.levels.L3} · L2 ${stats.levels.L2} · L1 ${stats.levels.L1}）`);

  if (state.result && state.query) {
    const intent = state.result.intent?.label ? `，意图识别为「${state.result.intent.label}」` : "";
    lines.push(`查询：「${state.query}」${intent} → ${state.result.results.length} 条结果`);
    for (const entry of state.result.results.slice(0, 3)) {
      const parts = entry.parts ?? {};
      lines.push(
        `  · ${entry.file.name}｜得分 ${Number(entry.score ?? 0).toFixed(2)}（词法 ${Number(parts.lexical ?? 0).toFixed(2)} / 规则 ${Number(parts.rule ?? 0).toFixed(2)} / 属性 ${Number(parts.attr ?? 0).toFixed(2)}）`,
      );
    }
  } else if (state.query) {
    lines.push(`查询：「${state.query}」（暂无结果）`);
  } else {
    lines.push("尚未检索（当前是文件清单视图）");
  }

  lines.push("全部解析与检索在本机完成，未上传任何文件或文件名。");
  return lines.join("\n");
}

function renderProviderList(query = "") {
  const box = $("ai-providers");
  if (!box) return;
  box.innerHTML = renderProviders(filterProviders(query), state.aiProvider ?? "");
}

/**
 * 焦点陷阱：菜单是带遮罩的模态面板，Tab 必须留在里面。
 * 只在真的能从外面拿到焦点时才拦——菜单里没有可聚焦元素就直接放行。
 */
function trapTabKey(container, event) {
  if (event.key !== "Tab") return;
  const items = [...(container.querySelectorAll?.("summary, button, input, select, textarea, a[href]") ?? [])].filter(
    (element) => !element.disabled && !element.hidden,
  );
  if (items.length === 0) return;
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (event.shiftKey && (active === first || !container.contains?.(active))) {
    event.preventDefault?.();
    last.focus?.();
    return;
  }
  if (!event.shiftKey && (active === last || !container.contains?.(active))) {
    event.preventDefault?.();
    first.focus?.();
  }
}

/** 展开/收起按钮的无障碍状态：屏幕阅读器靠它知道面板是开是关 */
/** 面板打开后把焦点移到第一个可操作元素，键盘用户不必再 Tab 一圈 */
function focusFirst(panel) {
  const target = panel?.querySelector?.("summary, input, textarea, button");
  target?.focus?.();
}

function setExpanded(buttonId, expanded) {
  const button = $(buttonId);
  if (button) button.setAttribute?.("aria-expanded", String(Boolean(expanded)));
}

/**
 * 面板模式：怎么用 / 自定义规则 / 智能解析 打开时，它们是"另一页"，
 * 底下的统计、清单、证据、时间轴都跟当前要做的事无关，留着只是噪音。
 * 关掉面板就恢复——不改任何数据，只是把视图让出来。
 */
const PANEL_IDS = ["help", "rules", "ai"];

function syncPanelMode() {
  const body = document.body;
  if (!body?.classList) return;
  const open = PANEL_IDS.filter((id) => {
    const panel = $(id);
    return panel && !panel.hidden;
  });
  body.classList.toggle("panel-mode", open.length > 0);
}

function toggleAiPanel() {
  const panel = $("ai");
  if (!panel) return;
  panel.hidden = !panel.hidden;
  setExpanded("btn-ai", !panel.hidden);
  syncPanelMode();
  if (panel.hidden) return;
  focusFirst(panel);

  $("ai-base").value = state.ai.baseUrl ?? "";
  $("ai-model").value = state.ai.model ?? "";
  $("ai-key").value = state.ai.apiKey ?? "";
  $("ai-enabled").checked = Boolean(state.ai.enabled);
  $("ai-search").value = "";
  renderProviderList("");
  showAiStatus("");
}

/** 点某个厂商预设：把地址与模型填进表单，光标留给 Key */
function applyProvider(id) {
  const provider = getProvider(id);
  if (!provider) return;
  state.aiProvider = provider.id;
  $("ai-base").value = provider.baseUrl;
  $("ai-model").value = provider.model;
  renderProviderList($("ai-search").value ?? "");
  showAiStatus(`已填入 ${provider.name}，请补充 API Key`);
}

function showAiStatus(message) {
  const box = $("ai-status");
  if (!box) return;
  box.hidden = !message;
  box.textContent = message;
}

/** 帮助面板：快捷键、检索写法、隐私边界、已知限制 */
function toggleHelpPanel() {
  const panel = $("help");
  if (!panel) return;
  panel.hidden = !panel.hidden;
  setExpanded("btn-help", !panel.hidden);
  syncPanelMode();
  focusFirst(panel);
  if (!panel.hidden) {
    const slot = $("help-version");
    if (slot) slot.textContent = `v${VERSION}`;
  }
}

function saveAiSettings() {
  const config = {
    baseUrl: String($("ai-base").value ?? "").trim(),
    model: String($("ai-model").value ?? "").trim(),
    apiKey: String($("ai-key").value ?? "").trim(),
    enabled: Boolean($("ai-enabled").checked),
  };

  if (config.enabled && (!config.baseUrl || !config.apiKey)) {
    showAiStatus("启用前需要填写接口地址与 API Key");
    return;
  }

  state.ai = config;
  saveAiConfig(config);
  showAiStatus("");
  setNote(
    config.enabled
      ? "已启用智能解析：只发送查询文本，不发送文件名、路径或正文。"
      : "已关闭智能解析，检索完全在本地完成。",
  );
}

/**
 * @param {string} query
 * @param {{ignore?:string[]}} [options] 传 ignore 表示这次先不管某个约束（供「放宽」标签用）
 */
async function runSearch(query, options = {}) {
  state.query = query;
  state.selected = null;
  state.activeIndex = -1;
  state.listLimit = 200;
  state.suggestion = suggestCorrection(query);
  state.aiNote = "";

  if (!query.trim()) {
    state.result = null;
    setNote("");
    renderAssist();
    render();
    return;
  }

  // A 层：可选的大模型解析。只发查询文本；失败就退回本地解析，不阻塞检索。
  let aiParsed = null;
  if (aiReady()) {
    try {
      aiParsed = await requestAiParse(query);
      state.aiNote = `AI 解析：${describeAiParsed(aiParsed)}`;
    } catch (error) {
      state.aiNote = `AI 解析失败，已回退本地规则${error instanceof Error ? `（${error.message}）` : ""}`;
    }
  }

  const result = search(state.files, query, {
    ...options,
    contents: state.contents,
    contentTokens: state.contentTokens,
    aiParsed,
  });
  state.result = result;

  // 记录最近搜索（只在真的搜到东西时记，避免堆积无效查询）
  // 边打边搜传 skipHistory：否则"身/身份/身份证"会被记成三条
  if (!options.skipHistory && result.results.length > 0) {
    state.history = addHistory(state.history, query);
    saveHistory(state.history);
    renderHistorySlot();
  }

  setNote(result.note ?? "");
  renderAssist();
  renderReplayPanel();
  render();
}

const MAX_HASH_BYTES = 64 * 1024 * 1024;

/**
 * 内容哈希：SHA-256。读不到内容就抛错，让 findDuplicates 如实跳过并计数，
 * 而不是把「读不到」当成「不重复」。
 */
async function contentHash(file) {
  const blob = state.blobs.get(file.id);
  if (!blob) throw new Error("缺少文件内容");

  const digest = async (bytes) => new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));

  // 分块读取：大文件不再整个塞进内存
  if (typeof blob.slice === "function") {
    return hashFileStream(blob, { digest });
  }

  // 兜底（极简环境没有 slice）：整读，并限制大小
  if (typeof blob.arrayBuffer !== "function") throw new Error("无法读取内容");
  if (blob.size > 64 * 1024 * 1024) throw new Error("文件过大，已跳过");
  return Array.from(await digest(new Uint8Array(await blob.arrayBuffer())), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

/** 查重复：只在有真实文件内容时可用 */
async function runDuplicateCheck() {
  const slot = $("duplicates");
  if (!slot) return;

  // crypto.subtle 只在安全上下文可用：双击 index.html 打开时它是 undefined。
  // 与其点了没反应，不如直接说清楚为什么、怎么办。
  const secure = globalThis.isSecureContext !== false && Boolean(globalThis.crypto?.subtle);
  if (!secure) {
    slot.innerHTML = "";
    setNote("查重复需要浏览器的安全上下文：请用 http://localhost 或 https 打开（直接双击本地文件时浏览器不给哈希能力）。");
    return;
  }

  if (!state.blobs || state.blobs.size === 0) {
    slot.innerHTML = "";
    setNote(
      duplicateHint({
        source: state.source,
        hasBlobs: false,
        restored: Boolean(state.scanBase) && state.source !== "示例数据",
      }),
    );
    return;
  }

  setNote("正在比对文件内容…");
  try {
    const result = await findDuplicates(state.files, contentHash, { minSizeKB: 64 });
    state.duplicates = result;
    slot.innerHTML = renderDuplicates(result);
    const wasted =
      result.totalWastedKB >= 1024
        ? `${(result.totalWastedKB / 1024).toFixed(1)} MB`
        : `${result.totalWastedKB} KB`;
    setNote(`已比对 ${result.checkedFiles} 个同尺寸文件，发现 ${result.groups.length} 组重复，可回收 ${wasted}。`);
  } catch (error) {
    setNote(`重复检测失败：${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * 应用一次真实扫描：算增量 → 更新状态 → 写入本地快照。
 * @param {object[]} files
 * @param {string} source
 * @param {boolean} truncated
 * @param {Map<string,File>} [blobs] 本次扫描拿到的 File 句柄（仅内存，用于内容哈希）
 */
async function applyScan(files, source, truncated, blobs, skipped = []) {
  const diff = state.scanBase ? diffScans(state.scanBase, files) : null;

  state.files = files;
  state.source = source;
  state.result = null;
  state.blobs = blobs instanceof Map ? blobs : new Map();
  state.contents = new Map();
  state.contentDone = new Set();
  state.duplicates = null;
  state.similar = null;
  state.selected = null;
  state.activeIndex = -1;
  state.listLimit = 200;
  state.adviceFilter = null;
  state.scanSkipped = Array.isArray(skipped) ? skipped : [];
  state.scanBase = files;
  const fallbackBtn = $("btn-pick-fallback");
  if (fallbackBtn) fallbackBtn.hidden = true;

  const bits = [];
  if (truncated) bits.push("文件超过 5000 个，已截断");
  if (state.scanSkipped.length > 0) {
    bits.push(`${state.scanSkipped.length} 个条目读不了已跳过（点「扫描诊断」看明细）`);
  }
  bits.push(
    diff
      ? `新增 ${diff.added} · 变更 ${diff.changed} · 移除 ${diff.removed}`
      : `已索引 ${files.length} 个文件`,
  );
  const counts = await hydrateIndex();
  if (counts.total > 0) bits.push(`词表索引可用：${counts.total} 个文件可直接搜`);
  setNote(bits.join("；"));
  render();

  const saved = await saveSnapshot(toSnapshot(files, { source, scannedAt: Date.now() }));
  if (!saved) setNote(`${bits.join("；")}（本次结果未能写入本地缓存，下次仍需重扫）`);
}

/** 打开页面时先尝试恢复上次扫描，避免「每次都从零开始」 */
/**
 * 从 IndexedDB 读回词表索引。
 * 失效记录（文件大小/时间变了）与孤儿记录（文件不在了）会被丢掉——
 * 宁可这次搜不到，也不要拿旧内容的词骗人。
 */
async function hydrateIndex() {
  if (typeof indexedDB === "undefined") return { total: 0, stale: 0, orphan: 0 };
  const records = await loadIndexRecords();
  const { tokens, counts } = recordsToTokenMap(records, state.files);
  state.contentTokens = tokens.size > 0 ? tokens : null;
  state.indexCounts = counts;
  return counts;
}

async function restore() {
  const snapshot = await loadSnapshot();
  if (!snapshot || !Array.isArray(snapshot.files) || snapshot.files.length === 0) return;

  state.files = snapshot.files;
  state.source = snapshot.source || "上次扫描";
  state.scanBase = snapshot.files;
  state.activeIndex = -1;
  const minutes = Math.max(0, Math.round((Date.now() - snapshot.scannedAt) / 60000));
  const counts = await hydrateIndex();
  setNote(
    `已恢复上次扫描：${snapshot.files.length} 个文件，${minutes} 分钟前` +
      (counts.total > 0 ? `；词表索引 ${counts.total} 个文件可直接搜` : "；还没有词表索引，可点「抽正文」建立"),
  );
  render();
}

/** 当前列表里能键盘选中的条目（结果卡或文件行） */
/**
 * 键盘当前能看到的条目 —— 必须和 renderPanes 用同一条流水线（筛选 + 排序），
 * 否则筛选之后按方向键会选中看不见的那一条。
 */
function visibleItems() {
  if (state.result) {
    return viewEntries(state.result.results, { isResult: true }).map((entry) => ({ file: entry.file, entry }));
  }
  const shown = viewEntries(currentScope()).slice(0, state.listLimit);
  return shown.map((file) => ({ file, entry: null }));
}

/** 把当前选中项展开到右侧证据面板 */
function selectActive() {
  const items = visibleItems();
  const index = clampIndex(state.activeIndex, items.length);
  if (index < 0) return;
  const item = items[index];
  state.activeIndex = index;
  state.selected = item.entry ?? toEntry(item.file);
  renderPanes();
}

const RULES_KEY = "jiili-rules";
const AI_KEY = "jiili-ai";
const HISTORY_KEY = "jiili-history";

/** 读取最近搜索（脏数据一律清洗掉） */
function loadHistory() {
  try {
    if (typeof localStorage === "undefined") return [];
    return normalizeHistory(JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "[]"));
  } catch {
    return [];
  }
}

function saveHistory(list) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
  } catch {
    /* 存不下就算了 */
  }
}

function renderHistorySlot() {
  const slot = $("history");
  if (!slot) return;
  slot.innerHTML = renderHistory(state.history ?? []);
}

const DEFAULT_AI = { baseUrl: "", model: "", apiKey: "", enabled: false };

function loadAiConfig() {
  try {
    if (typeof localStorage === "undefined") return { ...DEFAULT_AI };
    const raw = localStorage.getItem(AI_KEY);
    return raw ? { ...DEFAULT_AI, ...JSON.parse(raw) } : { ...DEFAULT_AI };
  } catch {
    return { ...DEFAULT_AI };
  }
}

function saveAiConfig(config) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(AI_KEY, JSON.stringify(config));
  } catch {
    /* 存不下就算了，本次会话仍然生效 */
  }
}

function readStoredRules() {
  try {
    if (typeof localStorage === "undefined") return "";
    return localStorage.getItem(RULES_KEY) ?? "";
  } catch {
    return "";
  }
}

function writeStoredRules(text) {
  try {
    if (typeof localStorage === "undefined") return;
    if (text) localStorage.setItem(RULES_KEY, text);
    else localStorage.removeItem(RULES_KEY);
  } catch {
    /* 存储不可用时忽略：规则只在本次会话生效 */
  }
}

function showRuleErrors(errors) {
  const box = $("rules-errors");
  if (!box) return;
  if (!errors || errors.length === 0) {
    box.hidden = true;
    box.textContent = "";
    return;
  }
  box.hidden = false;
  box.textContent = errors.join("\n");
}

function toggleRulesPanel() {
  const panel = $("rules");
  if (!panel) return;
  panel.hidden = !panel.hidden;
  setExpanded("btn-rules", !panel.hidden);
  syncPanelMode();
  if (!panel.hidden) {
    $("rules-text").value = readStoredRules();
    showRuleErrors([]);
  }
  focusFirst(panel);
}

function saveRules() {
  const text = $("rules-text").value;
  const { rules, errors } = parseRules(text);

  if (errors.length > 0) {
    showRuleErrors(errors);
    return;
  }

  setCustomRules(rules);
  writeStoredRules(text);
  showRuleErrors([]);
  setNote(`已应用 ${rules.length} 条自定义规则（本机生效，不上传）。`);
  render();
}

function clearRules() {
  $("rules-text").value = "";
  setCustomRules([]);
  writeStoredRules("");
  showRuleErrors([]);
  setNote("已清空自定义规则，恢复内建规则。");
  render();
}


/**
 * 正文抽取 Worker：非 PDF 的解析放到后台线程。
 * Worker 不可用、报错或超时都返回 null，调用方回退到主线程解析——
 * 宁可慢，也不能因为一个线程问题让「抽正文」整体失效。
 */
const WORKER_TIMEOUT = 8000;
let extractWorker;
let extractSeq = 0;

function ensureExtractWorker() {
  if (extractWorker !== undefined) return extractWorker;
  if (typeof Worker === "undefined") {
    extractWorker = null;
    return null;
  }
  try {
    extractWorker = new Worker(new URL("./extractWorker.js", import.meta.url), { type: "module" });
    extractWorker.addEventListener("error", () => {
      extractWorker = null;
    });
  } catch {
    extractWorker = null;
  }
  return extractWorker;
}

function extractInWorker(worker, bytes, name) {
  return new Promise((resolve) => {
    const id = ++extractSeq;
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      worker.removeEventListener?.("message", onMessage);
      resolve(value);
    };
    const onMessage = (event) => {
      if (event?.data?.id !== id) return;
      finish(event.data?.result ?? null);
    };
    worker.addEventListener("message", onMessage);
    setTimeout(() => finish(null), WORKER_TIMEOUT);
    // 不转移所有权：超时后主线程还要自己解析
    worker.postMessage({ id, name, bytes });
  });
}

const MAX_CONTENT_FILES = 1500;
const CONTENT_BATCH = 200;
const MAX_CONTENT_BYTES = 8 * 1024 * 1024;

/** 浏览器端的 deflate 解压（DecompressionStream 只有异步接口） */
async function inflateRawBrowser(bytes) {
  if (typeof DecompressionStream === "undefined") throw new Error("当前浏览器不支持解压");
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * 抽取正文并建索引：用户主动触发，正文只在内存中。
 * 如实统计「抽到 / 不支持 / 失败」三类，不把失败说成成功。
 */
async function runContentIndex() {
  if (!state.blobs || state.blobs.size === 0) {
    setNote("正文抽取需要真实文件内容：示例数据不含文件，请先「选择本地目录」。");
    return;
  }

  // 断点续抽：已经处理过的文件不再重复读
  const done = state.contentDone instanceof Set ? state.contentDone : new Set();
  const candidates = state.files.filter((file) => state.blobs.has(file.id));
  const pending = candidates.filter((file) => !done.has(file.id));

  if (pending.length === 0) {
    setNote(`这 ${candidates.length} 个文件都已处理过；重新选择目录可重抽。`);
    return;
  }

  const contents = new Map(state.contents ?? []);
  let ok = 0;
  let unsupported = 0;
  let failed = 0;
  let rough = 0;
  let ocrCount = 0;
  let truncated = 0;

  const plan = planBatches(pending.length, CONTENT_BATCH, MAX_CONTENT_FILES);
  let processed = 0;

  for (const [start, end] of plan.batches) {
    for (let index = start; index < end; index += 1) {
      const file = pending[index];
      const blob = state.blobs.get(file.id);
      if (!blob || typeof blob.arrayBuffer !== "function") {
        failed += 1;
        done.add(file.id);
        continue;
      }
      if (blob.size > MAX_CONTENT_BYTES) {
        unsupported += 1;
        done.add(file.id);
        continue;
      }

      try {
        // 图片没有文字层，只能交给 OCR（仅 APK 内、ML Kit 可用时）
        if (hasOcr() && isImageName(file.name)) {
          const ocr = await ocrImage(file.id);
          if (!ocr.error && String(ocr.text ?? "").trim()) {
            contents.set(file.id, String(ocr.text).trim());
            ok += 1;
            ocrCount += 1;
          } else {
            unsupported += 1;
          }
          done.add(file.id);
          continue;
        }

        const bytes = new Uint8Array(await blob.arrayBuffer());
        const isPdf = /\.pdf$/i.test(file.name);
        let result = null;
        if (!isPdf) {
          const worker = ensureExtractWorker();
          if (worker) result = await extractInWorker(worker, bytes, file.name);
        }
        if (!result) {
          result = await extractTextFromBytes(bytes, file.name, {
            inflateRaw: inflateRawBrowser,
            // PDF 解析器按需加载：没有 PDF 就不会下载这 1.8MB
            pdfExtract: extractPdfFromBrowser,
          });
        }
        if (result.kind === "text" || result.kind === "ooxml" || result.kind === "pdf" || result.kind === "doc") {
          contents.set(file.id, result.text);
          ok += 1;
          if (result.kind === "doc") rough += 1;
          // 截断要说出来：否则用户搜不到后半段，只会以为「检索坏了」
          if (result.truncated) {
            truncated += 1;
            if (!state.truncatedIds) state.truncatedIds = new Set();
            state.truncatedIds.add(file.id);
            file.truncated = true;
          }
        } else {
          unsupported += 1;
        }
      } catch {
        failed += 1;
      }
      done.add(file.id);
    }

    processed = end;
    // 分批之间让出主线程，进度才能刷出来、界面也不至于卡死
    setNote(`正在抽取正文… ${processed}/${plan.limit}（本地解析，不上传）`);
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  state.contents = contents;
  state.contentDone = done;
  const remaining = candidates.length - done.size;
  const bits = [`已抽取 ${contents.size} 个文件的正文（本次新增 ${ok} 个）`];
  if (unsupported > 0) bits.push(`${unsupported} 个不支持（无文本/扫描件等）`);
  if (failed > 0) bits.push(`${failed} 个读取失败`);
  if (rough > 0) bits.push(`其中 ${rough} 个是旧版 .doc/.xls 粗提取，可能有遗漏`);
  if (ocrCount > 0) bits.push(`其中 ${ocrCount} 个来自图片 OCR（本机识别）`);
  if (truncated > 0) bits.push(`${truncated} 个正文过长，只索引了前 40 页 / 2 万字（条目上会标出来）`);
  if (remaining > 0) bits.push(`还有 ${remaining} 个未处理，再点一次「抽正文」会接着抽`);
  // 词表落盘：只写词，不写原文（策划书 7.2 的字段）
  const fileList = state.files.filter((file) => contents.has(file.id));
  const tokensById = new Map(
    fileList.map((file) => [file.id, tokenize(String(contents.get(file.id) ?? ""))]),
  );
  const savedIndex = await writeTokensForFiles(fileList, tokensById);
  if (savedIndex.ok && savedIndex.written > 0) {
    state.contentTokens = tokensById;
    bits.push(`词表已存本机（${savedIndex.written} 个文件，只存词不存原文），下次打开可直接搜`);
  } else if (!savedIndex.ok) {
    bits.push("词表未能写入本机存储（下次打开需重抽）");
  }
  bits.push("正文只在内存中，不上传");

  setNote(bits.join(" · "));
  if (state.result) runSearch(state.query);
  else render();
}

/**
 * 选择入口的平台策略（不再依赖 UA 判断，避免被"桌面版 UA"骗到）：
 *  - 主按钮「选择文件（多选）」：永远走 <input type=file multiple>，手机桌面都能用
 *  - 次按钮「选文件夹…」：只在真的支持 showDirectoryPicker 的桌面浏览器上出现
 */
function configurePicker() {
  const dirButton = $("btn-pick-dir");
  const fileButton = $("btn-pick");

  if (fileButton) {
    fileButton.textContent = hasNative() ? "扫描手机" : "选择文件（多选）";
    fileButton.title = hasNative()
      ? "读取手机里的文件清单（只读，不上传）"
      : "手机 / 桌面都能用；需要保留目录结构时用「选文件夹」";
  }

  if (dirButton) {
    if (hasNative()) {
      // 装进 APK 后，「选文件夹」走系统目录授权（SAF），保留目录结构
      dirButton.hidden = false;
      dirButton.textContent = "选文件夹…";
      dirButton.title = "用系统目录授权读某个文件夹（保留目录结构）";
    } else {
      // 浏览器里：只有桌面 Chrome/Edge 有目录能力
      dirButton.hidden = !(supportsDirectoryPicker() && !isMobileBrowser());
    }
  }
}

/**
 * 扫描手机（MediaStore）：只拿元数据，正文按需再取。
 * 数据边界：桥只读不写，扫到的清单只存在本机内存。
 */
async function runNativeScan() {
  setNote("正在读取手机文件清单…");
  const result = await scanDevice();

  if (result.error) {
    setNote(result.error === "no-native" ? "当前环境没有原生桥，请用「选择文件」。" : `扫描失败：${result.message ?? result.error}`);
    return;
  }

  const files = toRecords(result.files, "手机扫描");
  if (files.length === 0) {
    setNote("没有读到文件。请确认已授予媒体读取权限，或换「选文件夹」试试。");
    return;
  }

  // 正文按需读取：只有真的抽正文时才会通过桥取字节
  const blobs = new Map();
  for (const item of result.files ?? []) {
    if (!item?.uri) continue;
    blobs.set(item.uri, lazyBlob(item.uri, item.sizeKB));
  }

  await applyScan(files, "手机扫描 · MediaStore", Boolean(result.truncated), blobs);
}

/** 用系统目录授权（SAF）读一个文件夹，保留目录结构 */
async function runNativeTree() {
  setNote("请选择要读取的文件夹…");
  const result = await pickTree();

  if (result.canceled) {
    setNote("已取消选择文件夹。");
    return;
  }
  if (result.error) {
    setNote(`读取文件夹失败：${result.message ?? result.error}`);
    return;
  }

  const files = toRecords(result.files, "手机文件夹");
  if (files.length === 0) {
    setNote("这个文件夹里没有读到文件。");
    return;
  }

  const blobs = new Map();
  for (const item of result.files ?? []) {
    if (!item?.uri) continue;
    blobs.set(item.uri, lazyBlob(item.uri, item.sizeKB));
  }

  await applyScan(files, "手机文件夹 · 系统目录授权", false, blobs);
}

/** 在 App 内置浏览器里打开时，说明限制并给出「复制链接」的出路 */
function showInAppNotice() {
  const banner = $("inapp");
  if (!banner) return;

  const env = detectInAppBrowser(typeof navigator !== "undefined" ? navigator.userAgent : "");
  if (!env.inApp) return;

  const nameSlot = $("inapp-name");
  if (nameSlot) nameSlot.textContent = env.name;
  banner.hidden = false;

  $("btn-copy-link").addEventListener("click", async () => {
    const url = typeof location !== "undefined" ? location.href : "";
    try {
      await navigator.clipboard.writeText(url);
      setNote("链接已复制，粘贴到 Chrome / Safari 打开即可安装。");
    } catch {
      setNote(`复制失败，请手动输入：${url}`);
    }
  });
}

function boot() {
  // 先把上次保存的自定义规则与智能解析配置装回去，再渲染首屏
  state.ai = loadAiConfig();
  state.history = loadHistory();
  const storedRules = readStoredRules();
  if (storedRules) {
    const { rules } = parseRules(storedRules);
    if (rules.length > 0) setCustomRules(rules);
  }

  render();

  $("btn-search").addEventListener("click", () => runSearch($("q").value));
  $("q").addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    if (liveTimer) {
      clearTimeout(liveTimer);
      liveTimer = null;
    }
    runSearch($("q").value);
  });

  // 边打边搜：索引已按数据集缓存（4000 文件约 3ms），不必等到回车
  // 中文输入法拼字期间不触发（isComposing），否则会把拼音当查询
  let liveTimer = null;
  const scheduleLiveSearch = (value) => {
    if (liveTimer) clearTimeout(liveTimer);
    liveTimer = setTimeout(() => {
      liveTimer = null;
      if (value.trim().length === 0) {
        state.result = null;
        state.query = "";
        renderAssist();
        render();
        return;
      }
      runSearch(value, { skipHistory: true });
    }, 160);
  };

  $("q").addEventListener("input", (event) => {
    if (event.isComposing) return;
    scheduleLiveSearch(String(event.target?.value ?? ""));
  });
  $("q").addEventListener("compositionend", (event) => {
    scheduleLiveSearch(String(event.target?.value ?? ""));
  });

  const sortSelect = $("sort");
  if (sortSelect) {
    sortSelect.value = state.sort;
    sortSelect.addEventListener("change", (event) => {
      state.sort = String(event.target?.value ?? "score");
      state.activeIndex = -1;
      renderPanes();
    });
  }

  $("btn-sample").addEventListener("click", () => {
    state.files = SAMPLE_FILES;
    state.source = "示例数据";
    state.result = null;
    state.selected = null;
    state.suggestion = null;
    state.blobs = new Map();
    state.contents = new Map();
    state.contentDone = new Set();
    state.duplicates = null;
    state.similar = null;
    state.activeIndex = -1;
    state.listLimit = 200;
    $("q").value = "";
    setNote("");
    renderAssist();
    $("duplicates").innerHTML = "";
    render();
  });

  // 主入口：多选文件（手机 / 桌面都可靠）
  $("btn-pick").addEventListener("click", () => {
    if (hasNative()) {
      runNativeScan();
      return;
    }
    $("file-input").click();
  });

  // 次入口：整个文件夹（桌面走 FSA；装进 APK 走 SAF）
  $("btn-pick-dir").addEventListener("click", async () => {
    if (hasNative()) {
      await runNativeTree();
      return;
    }
    if (!supportsDirectoryPicker()) {
      $("dir-input").click();
      return;
    }
    try {
      const { files, truncated, source, blobs, skipped } = await pickDirectory();
      await applyScan(files, `本地目录 · ${source}`, truncated, blobs, skipped);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const fallback = $("btn-pick-fallback");
      if (message.includes("abort") || message.includes("Abort")) {
        setNote("已取消选择目录，示例数据仍可正常演示。");
      } else if (/filesystem|could not be modified|NotAllowed|Security|NoModificationAllowed/i.test(message)) {
        // 目录选择器本身读不了（常见于网盘、加密盘、受策略保护的目录）。
        // 换一条完全不同的通道：<input webkitdirectory>，它不经过 File System Access。
        if (fallback) fallback.hidden = false;
        setNote("这个目录无法用「选文件夹」读取（系统文件状态限制）。点「改用文件夹选择框」走另一条通道，不用改文件夹。");
      } else {
        if (fallback) fallback.hidden = false;
        setNote(`读取目录失败：${message}。可点「改用文件夹选择框」重试，或换 Chrome/Edge。`);
      }
    }
  });

  // 退路：webkitdirectory 不经过 File System Access，能绕过"文件系统状态"限制
  $("btn-pick-fallback").addEventListener("click", () => {
    $("btn-pick-fallback").hidden = true;
    $("dir-input").click();
  });

  $("file-input").addEventListener("change", async (event) => {
    const picked = event.target.files;
    if (!picked || picked.length === 0) return;
    const { files, truncated, blobs } = filesFromInput(picked);
    await applyScan(files, "本地文件 · 多选", truncated, blobs);
  });

  $("dir-input").addEventListener("change", async (event) => {
    const picked = event.target.files;
    if (!picked || picked.length === 0) return;
    const { files, truncated, blobs } = filesFromInput(picked);
    await applyScan(files, "本地目录 · 浏览器目录选择", truncated, blobs);
  });

  $("btn-clear-index").addEventListener("click", async () => {
    const ok = await clearIndexRecords();
    state.contentTokens = null;
    state.contents = new Map();
    state.contentDone = new Set();
    state.indexCounts = { total: 0, stale: 0, orphan: 0 };
    setNote(
      ok
        ? "已清空词表索引：本机 IndexedDB 里不再有词条，内存里的正文也一并清除。"
        : "清空失败：当前浏览器不支持 IndexedDB 或存储不可用。",
    );
    renderPanes();
  });

  $("btn-dup").addEventListener("click", runDuplicateCheck);
  $("btn-content").addEventListener("click", runContentIndex);
  $("btn-rules").addEventListener("click", toggleRulesPanel);
  $("btn-ai").addEventListener("click", toggleAiPanel);
  $("btn-help").addEventListener("click", toggleHelpPanel);
  $("btn-ai-save").addEventListener("click", saveAiSettings);
  $("ai-search").addEventListener("input", (event) => renderProviderList(event.target.value ?? ""));
  $("ai-providers").addEventListener("click", (event) => {
    const button = event.target.closest?.("[data-provider]");
    if (!button) return;
    applyProvider(button.getAttribute("data-provider"));
  });
  $("btn-replay").addEventListener("click", () => {
    state.showReplay = !state.showReplay;
    setExpanded("btn-replay", state.showReplay);
    renderReplayPanel();
  });
  $("btn-rules-save").addEventListener("click", saveRules);
  $("btn-rules-clear").addEventListener("click", clearRules);

  // 主题：投影/强光环境需要浅色。手动选择优先于系统偏好，并存本机。
  const themeButton = $("btn-theme");
  if (themeButton) {
    applyTheme(readTheme());
    themeButton.addEventListener("click", () => {
      // 用按钮上记的目标态，auto 模式下也能正确切换（不能只看 data-theme）
      const next = themeButton.dataset?.target ?? (document.documentElement?.dataset?.theme === "light" ? "dark" : "light");
      applyTheme(next);
      writeTheme(next);
    });
  }

  // 跟随系统时，系统主题变了要同步图标（手动选过就不打扰）
  globalThis.matchMedia?.("(prefers-color-scheme: light)")?.addEventListener?.("change", () => {
    if (readTheme() === "auto") applyTheme("auto");
  });

  $("btn-csv").addEventListener("click", () => {
    // 导出「当前屏幕上这一份」：筛选与排序都已生效，和看到的一致
    const isResult = Boolean(state.result);
    const entries = isResult ? viewEntries(state.result.results, { isResult: true }) : viewEntries(currentScope());
    const csv = filesToCsv(entries, { withScore: isResult, metaOf: classifyFile });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    link.href = url;
    link.download = `迹理-${isResult ? "检索结果" : "文件清单"}-${stamp}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    setNote(`已导出 ${entries.length} 行 CSV（含筛选与排序结果，Excel 可直接打开）。`);
  });

  $("btn-copy-summary").addEventListener("click", async () => {
    const text = buildSummaryText();
    try {
      await navigator.clipboard.writeText(text);
      setNote("摘要已复制到剪贴板（纯文本，可直接贴进文档）。");
    } catch {
      setNote("复制失败：浏览器未授予剪贴板权限，可以改用「导出报告」。");
    }
  });

  $("btn-export").addEventListener("click", () => {
    const html = renderReportHtml({
      files: state.files,
      results: state.result?.results ?? [],
      query: state.query,
      timeline: state.timeline,
      duplicates: state.duplicates,
      similar: state.similar,
      version: VERSION,
    });
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    link.href = url;
    link.download = `迹理报告-${stamp}.html`;
    link.click();
    URL.revokeObjectURL(url);
    setNote("报告已生成（HTML，双击即可打开，未上传任何内容）。");
  });

  document.addEventListener("click", (event) => {
    // 清空最近搜索
    if (event.target.closest("[data-history-clear]")) {
      state.history = [];
      saveHistory([]);
      renderHistorySlot();
      return;
    }

    // 点最近搜索：直接重跑
    const recent = event.target.closest("[data-history]");
    if (recent) {
      const query = recent.getAttribute("data-history") ?? "";
      $("q").value = query;
      runSearch(query);
      return;
    }

    // 「放宽 X」：本次先不管这个约束，不改写用户的查询文本
    const relax = event.target.closest("[data-relax]");
    if (relax) {
      runSearch(state.query, { ignore: [relax.getAttribute("data-relax")] });
      return;
    }

    // 纠错建议：点了才替换
    const correct = event.target.closest("[data-correct]");
    if (correct) {
      const word = correct.getAttribute("data-correct");
      $("q").value = word;
      runSearch(word);
      return;
    }

    // 筛选芯片：点了就是加/减一个呈现条件，不改检索打分
    const filterChip = event.target.closest("[data-filter]");
    if (filterChip) {
      const kind = filterChip.getAttribute("data-filter");
      const value = filterChip.getAttribute("data-value") ?? "";
      const bucket = kind === "level" ? state.filters.levels : kind === "type" ? state.filters.types : kind === "location" ? state.filters.locations : null;
      if (bucket) {
        if (bucket.has(value)) bucket.delete(value);
        else bucket.add(value);
        state.activeIndex = -1;
        render();
      }
      return;
    }

    if (event.target.closest("[data-filter-clear]")) {
      state.filters = emptyFilters();
      state.activeIndex = -1;
      render();
      return;
    }

    // 对比槽位：最多两个，满了就顶掉最早的
    const compareBtn = event.target.closest("[data-compare]");
    if (compareBtn) {
      const id = compareBtn.getAttribute("data-compare");
      const entry =
        state.result?.results.find((item) => item.file.id === id) ??
        (state.selected?.file?.id === id ? state.selected : null) ??
        (state.files.find((file) => file.id === id) ? toEntry(state.files.find((file) => file.id === id)) : null);
      if (entry && !state.compare.some((item) => item.entry.file.id === id)) {
        state.compare = [...state.compare, { entry }].slice(-2);
        setNote(`对比槽位 ${state.compare.length}/2。${state.compare.length === 2 ? "已在右侧显示对比。" : "再选一条即可对比。"}`);
        renderPanes();
      }
      return;
    }

    if (event.target.closest("[data-compare-clear]")) {
      state.compare = [];
      setNote("");
      renderPanes();
      return;
    }

    // 体检结论：只看这条建议涉及的文件。只改视图，不动数据、不删文件。
    const advicePick = event.target.closest("[data-advice]");
    if (advicePick) {
      try {
        const ids = JSON.parse(advicePick.getAttribute("data-advice") ?? "[]");
        state.adviceFilter = new Set(Array.isArray(ids) ? ids : []);
      } catch {
        state.adviceFilter = null;
      }
      state.result = null;
      state.selected = null;
      state.activeIndex = -1;
      render();
      return;
    }

    if (event.target.closest("[data-advice-clear]")) {
      state.adviceFilter = null;
      render();
      return;
    }

    // 时间轴：切换年份只改图表，不动查询
    const yearPick = event.target.closest("[data-year-pick]");
    if (yearPick) {
      state.timelineYear = Number(yearPick.getAttribute("data-year-pick"));
      render();
      return;
    }

    // 时间轴：点月份 → 填一条可读查询再搜（与「放宽」同样的原则：不改写用户的输入）
    const monthBtn = event.target.closest("[data-month]");
    if (monthBtn) {
      const [year, month] = String(monthBtn.getAttribute("data-month")).split("-");
      const query = `${Number(year)}年${Number(month)}月`;
      $("q").value = query;
      runSearch(query);
      return;
    }

    const yearBtn = event.target.closest("[data-year]");
    if (yearBtn) {
      const query = `${yearBtn.getAttribute("data-year")}年`;
      $("q").value = query;
      runSearch(query);
      return;
    }

    // 大目录分页：一次只渲染 200 行，点一下再多显示 200
    const more = event.target.closest("[data-more]");
    if (more) {
      state.listLimit += 200;
      renderPanes();
      return;
    }

    const row = event.target.closest("[data-id]");
    if (!row) return;
    const id = row.getAttribute("data-id");
    const fromResult = state.result?.results.find((r) => r.file.id === id);
    if (fromResult) {
      state.selected = fromResult;
    } else {
      const file = state.files.find((f) => f.id === id);
      if (!file) return;
      state.selected = toEntry(file);
    }
    renderPanes();
  });

  document.addEventListener("keydown", (event) => {
    const key = event.key;
    const tag = String(event.target?.tagName ?? "").toLowerCase();
    const typing = tag === "input" || tag === "textarea" || tag === "select";

    if (key === "ArrowDown" || key === "ArrowUp") {
      const length = visibleItems().length;
      if (length === 0) return;
      event.preventDefault?.();
      state.activeIndex = nextIndex(state.activeIndex, key === "ArrowDown" ? 1 : -1, length);
      renderPanes();
      return;
    }

    // Home / End：跳到第一个 / 最后一个
    if ((key === "Home" || key === "End") && !typing) {
      const length = visibleItems().length;
      if (length === 0) return;
      event.preventDefault?.();
      state.activeIndex = key === "Home" ? 0 : length - 1;
      renderPanes();
      return;
    }

    if (key === "Enter" && !typing) {
      selectActive();
      return;
    }

    // 「/」快速定位搜索框，但不要在输入框里吃掉这个字符
    if (key === "/" && !typing) {
      event.preventDefault?.();
      $("q").focus();
      return;
    }

    if (key === "Escape") {
      state.activeIndex = -1;
      if (typing) event.target.blur?.();
      renderPanes();
    }
  });

  // 窄屏把次级操作收进「更多」，避免九个按钮铺满半屏
  // 左上角 ≡ 悬浮菜单：收纳所有次级功能
  // 显隐用内联样式而不是只靠 [hidden]：即使浏览器仍缓存着旧 CSS，
  // 内联 display 的优先级也更高，菜单不会"常驻且收不起来"。
  const setMenuVisible = (visible) => {
    const menu = $("menu");
    const backdrop = $("menu-backdrop");
    if (menu) {
      menu.hidden = !visible;
      if (menu.style) menu.style.display = visible ? "grid" : "none";
    }
    if (backdrop) {
      backdrop.hidden = !visible;
      if (backdrop.style) backdrop.style.display = visible ? "block" : "none";
    }
    setExpanded("btn-menu", visible);
    $("btn-menu").setAttribute?.("aria-label", visible ? "关闭功能菜单" : "打开功能菜单");
    if (visible) focusFirst(menu);
  };

  const menuPanel = $("menu");
  menuPanel?.addEventListener?.("keydown", (event) => trapTabKey(menuPanel, event));

  // 滚到底自动续一页：保留「加载更多」按钮，键盘用户仍可显式点
  globalThis.addEventListener?.(
    "scroll",
    () => {
      if (state.result) return;
      const scope = currentScope();
      if (state.listLimit >= scope.length) return;
      const viewport = Number(globalThis.innerHeight ?? 0);
      const scrolled = Number(globalThis.scrollY ?? 0);
      const height = Number(document.body?.scrollHeight ?? 0);
      if (!viewport || !height) return;
      if (viewport + scrolled < height - 400) return;
      state.listLimit += 200;
      renderPanes();
    },
    { passive: true },
  );

  const closeMenu = () => setMenuVisible(false);
  const openMenu = () => {
    setMenuVisible(true);
    focusFirst($("menu"));
  };

  // 启动时先钉死一次，避免旧缓存里的样式让菜单默认展开
  setMenuVisible(false);

  $("btn-menu").addEventListener("click", () => {
    const isOpen = $("menu").hidden === false;
    if (isOpen) closeMenu();
    else openMenu();
  });

  $("menu-backdrop").addEventListener("click", closeMenu);

  // 点菜单里的任何一项，执行完顺手把菜单收起来
  $("menu").addEventListener("click", (event) => {
    if (event.target.closest?.("button")) closeMenu();
  });

  configurePicker();
  showInAppNotice();
  renderHistorySlot();

  // 注册 Service Worker：让每次打开都先向网络要最新版（离线时回落到缓存）。
  // 只在支持且是安全上下文时尝试，失败不影响页面使用。
  if (typeof navigator !== "undefined" && "serviceWorker" in navigator && typeof location !== "undefined" && location.protocol === "https:") {
    // 首次访问时还没有 SW 接管，这时不能因为 controllerchange 就刷新（会打断使用）
    const hadController = Boolean(navigator.serviceWorker.controller);

    // updateViaCache: "none" —— 别让浏览器拿 HTTP 缓存里的旧 sw.js 来比对版本
    navigator.serviceWorker
      .register(`./sw.js?v=${VERSION}`, { updateViaCache: "none" })
      .then((registration) => registration.update?.())
      .catch(() => {});

    // 新版本接管后自动刷新一次：用户按 F5 就够了，不必记 Ctrl+Shift+R
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController) return;
      if (state.swReloaded) return;
      state.swReloaded = true;
      globalThis.location?.reload?.();
    });
  }

  // 异步恢复上次扫描；失败时保持示例数据可用
  restore();
}

if (typeof document !== "undefined") boot();
