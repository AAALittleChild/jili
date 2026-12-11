/**
 * 界面装配：只负责「读事件 → 调内核 → 用 view 渲染」。
 * 没有框架，没有构建步骤，浏览器直接跑 ES 模块。
 */
import {
  search,
  suggestCorrection,
  buildTimeline,
  findDuplicates,
  findSimilar,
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
import { classify } from "../core/rules.js";
import {
  renderFileList,
  renderResultCards,
  renderEvidence,
  computeStats,
  renderReportHtml,
  renderAlternatives,
  renderCorrection,
  renderTimeline,
  renderDuplicates,
  duplicateHint,
  renderReplay,
  renderProviders,
  renderHistory,
} from "./view.js";
import { pickDirectory, supportsDirectoryPicker, filesFromInput, isMobileBrowser } from "./adapters.js";
import { extractPdfFromBrowser } from "./pdfjs.js";
import { nextIndex, clampIndex } from "./keys.js";
import { VERSION } from "../version.js";
import { diffScans, toSnapshot, loadSnapshot, saveSnapshot } from "./persist.js";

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

function renderStats() {
  const stats = computeStats(state.files);
  $("stats").innerHTML = `
    <div class="stat"><b>${stats.total}</b><span>扫描文件</span></div>
    <div class="stat l4"><b>${stats.levels.L4}</b><span>L4 机密</span></div>
    <div class="stat l3"><b>${stats.levels.L3}</b><span>L3 敏感</span></div>
    <div class="stat l2"><b>${stats.levels.L2}</b><span>L2 一般</span></div>
    <div class="stat l1"><b>${stats.levels.L1}</b><span>L1 安全</span></div>`;
}

function renderPanes() {
  if (state.result) {
    const { results, note } = state.result;
    $("list").innerHTML = `<h2>检索结果 <small>${results.length} 项</small></h2>${renderResultCards(results, state.activeIndex)}`;
    if (note) {
      $("list").insertAdjacentHTML("beforeend", `<p class="note inline">${note}</p>`);
    }
  } else {
    $("list").innerHTML = `<h2>文件清单 <small>${state.files.length} 个</small></h2>${renderFileList(state.files, state.activeIndex, state.listLimit)}`;
  }

  if (state.selected) {
    const similar = findSimilar(state.files, state.selected.file, { limit: 5, contents: state.contents });
    // 报告要用的「相似文件」：记下参照文件与结果
    state.similar = {
      target: state.selected.file,
      items: Array.isArray(similar) ? similar : (similar.items ?? []),
    };
    $("evidence").innerHTML = renderEvidence(state.selected, similar);
  } else {
    $("evidence").innerHTML = `<h2>判定证据</h2><p class="empty">点左边任意一条，查看它的等级依据与得分构成。</p>`;
  }
}

function render() {
  renderStats();
  renderPanes();
  const timelineSlot = $("timeline");
  if (timelineSlot) {
    const timeline = buildTimeline(state.files);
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
  const alternatives = state.result ? renderAlternatives(state.result.alternatives) : "";
  slot.innerHTML = `${correction}${aiNote}${alternatives}`;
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

function renderProviderList(query = "") {
  const box = $("ai-providers");
  if (!box) return;
  box.innerHTML = renderProviders(filterProviders(query), state.aiProvider ?? "");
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

function toggleAiPanel() {
  const panel = $("ai");
  if (!panel) return;
  panel.hidden = !panel.hidden;
  setExpanded("btn-ai", !panel.hidden);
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

  const result = search(state.files, query, { ...options, contents: state.contents, aiParsed });
  state.result = result;

  // 记录最近搜索（只在真的搜到东西时记，避免堆积无效查询）
  if (result.results.length > 0) {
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
async function applyScan(files, source, truncated, blobs) {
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
  state.scanBase = files;

  const bits = [];
  if (truncated) bits.push("文件超过 5000 个，已截断");
  bits.push(
    diff
      ? `新增 ${diff.added} · 变更 ${diff.changed} · 移除 ${diff.removed}`
      : `已索引 ${files.length} 个文件`,
  );
  setNote(bits.join("；"));
  render();

  const saved = await saveSnapshot(toSnapshot(files, { source, scannedAt: Date.now() }));
  if (!saved) setNote(`${bits.join("；")}（本次结果未能写入本地缓存，下次仍需重扫）`);
}

/** 打开页面时先尝试恢复上次扫描，避免「每次都从零开始」 */
async function restore() {
  const snapshot = await loadSnapshot();
  if (!snapshot || !Array.isArray(snapshot.files) || snapshot.files.length === 0) return;

  state.files = snapshot.files;
  state.source = snapshot.source || "上次扫描";
  state.scanBase = snapshot.files;
  state.activeIndex = -1;
  const minutes = Math.max(0, Math.round((Date.now() - snapshot.scannedAt) / 60000));
  setNote(`已恢复上次扫描：${snapshot.files.length} 个文件，${minutes} 分钟前`);
  render();
}

/** 当前列表里能键盘选中的条目（结果卡或文件行） */
function visibleItems() {
  if (state.result) return state.result.results.map((entry) => ({ file: entry.file, entry }));
  return state.files.map((file) => ({ file, entry: null }));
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
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const result = await extractTextFromBytes(bytes, file.name, {
          inflateRaw: inflateRawBrowser,
          // PDF 解析器按需加载：没有 PDF 就不会下载这 1.8MB
          pdfExtract: extractPdfFromBrowser,
        });
        if (result.kind === "text" || result.kind === "ooxml" || result.kind === "pdf" || result.kind === "doc") {
          contents.set(file.id, result.text);
          ok += 1;
          if (result.kind === "doc") rough += 1;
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
  if (remaining > 0) bits.push(`还有 ${remaining} 个未处理，再点一次「抽正文」会接着抽`);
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
    fileButton.textContent = "选择文件（多选）";
    fileButton.title = "手机 / 桌面都能用；需要保留目录结构时用「选文件夹」";
  }

  // 「选文件夹」只在桌面 Chrome/Edge 出现，避免手机点了没反应
  if (dirButton) {
    dirButton.hidden = !(supportsDirectoryPicker() && !isMobileBrowser());
  }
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
    if (event.key === "Enter") runSearch($("q").value);
  });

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
    $("file-input").click();
  });

  // 次入口：整个文件夹（仅桌面 Chrome/Edge 出现）
  $("btn-pick-dir").addEventListener("click", async () => {
    if (!supportsDirectoryPicker()) {
      $("dir-input").click();
      return;
    }
    try {
      const { files, truncated, source, blobs } = await pickDirectory();
      await applyScan(files, `本地目录 · ${source}`, truncated, blobs);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setNote(
        message.includes("abort") || message.includes("Abort")
          ? "已取消选择目录，示例数据仍可正常演示。"
          : `读取目录失败：${message}`,
      );
    }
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
  };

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
    // 版本号带在查询串里，让 SW 的缓存随版本更新（见 sw.js 顶部注释）
    navigator.serviceWorker.register(`./sw.js?v=${VERSION}`).catch(() => {});
  }

  // 异步恢复上次扫描；失败时保持示例数据可用
  restore();
}

if (typeof document !== "undefined") boot();
