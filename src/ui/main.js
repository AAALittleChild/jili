/**
 * 界面装配：只负责「读事件 → 调内核 → 用 view 渲染」。
 * 没有框架，没有构建步骤，浏览器直接跑 ES 模块。
 */
import { search } from "../core/index.mjs";
import { SAMPLE_FILES } from "../core/sample.mjs";
import { classify } from "../core/rules.mjs";
import {
  renderFileList,
  renderResultCards,
  renderEvidence,
  computeStats,
  renderReport,
} from "./view.js";
import { pickDirectory, supportsDirectoryPicker, filesFromInput } from "./adapters.js";

const state = {
  files: SAMPLE_FILES,
  source: "示例数据",
  query: "",
  result: null,
  selected: null,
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
    $("list").innerHTML = `<h2>检索结果 <small>${results.length} 项</small></h2>${renderResultCards(results)}`;
    if (note) {
      $("list").insertAdjacentHTML("beforeend", `<p class="note inline">${note}</p>`);
    }
  } else {
    $("list").innerHTML = `<h2>文件清单 <small>${state.files.length} 个</small></h2>${renderFileList(state.files)}`;
  }

  if (state.selected) {
    $("evidence").innerHTML = renderEvidence(state.selected);
  } else {
    $("evidence").innerHTML = `<h2>判定证据</h2><p class="empty">点左边任意一条，查看它的等级依据与得分构成。</p>`;
  }
}

function render() {
  renderStats();
  renderPanes();
  $("source-pill").textContent = state.source;
  $("engine-state").textContent =
    state.files.length > 0 ? `本地索引已就绪 · ${state.files.length} 个文件` : "本地索引为空";
}

function toEntry(file) {
  return { file, meta: classify(file.name, file.path), parts: { lexical: 0, rule: 0, attr: 0 }, matchedTokens: [], reason: "" };
}

function runSearch(query) {
  state.query = query;
  state.selected = null;
  if (!query.trim()) {
    state.result = null;
    setNote("");
    render();
    return;
  }
  const result = search(state.files, query);
  state.result = result;
  setNote(result.note ?? "");
  render();
}

function boot() {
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
    $("q").value = "";
    setNote("");
    render();
  });

  $("btn-pick").addEventListener("click", async () => {
    // 不支持 File System Access 时（比如 Android Chrome），退回 <input webkitdirectory>。
    // 两条路的产出形状一致，所以内核与渲染都不用改。
    if (!supportsDirectoryPicker()) {
      $("dir-input").click();
      return;
    }
    try {
      const { files, truncated, source } = await pickDirectory();
      state.files = files;
      state.source = `本地目录 · ${source}`;
      state.result = null;
      state.selected = null;
      setNote(truncated ? "文件超过 5000 个，已截断，只扫描了前 5000 个。" : "");
      render();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setNote(
        message.includes("abort") || message.includes("Abort")
          ? "已取消选择目录，示例数据仍可正常演示。"
          : `读取目录失败：${message}`,
      );
    }
  });

  $("dir-input").addEventListener("change", (event) => {
    const picked = event.target.files;
    if (!picked || picked.length === 0) return;
    const { files, truncated } = filesFromInput(picked);
    state.files = files;
    state.source = "本地目录 · 浏览器目录选择";
    state.result = null;
    state.selected = null;
    setNote(truncated ? "文件超过 5000 个，已截断，只扫描了前 5000 个。" : "");
    render();
  });

  $("btn-export").addEventListener("click", () => {
    const text = renderReport({
      files: state.files,
      results: state.result?.results ?? [],
      query: state.query,
    });
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    link.href = url;
    link.download = `迹理报告-${stamp}.txt`;
    link.click();
    URL.revokeObjectURL(url);
    setNote("报告已生成并下载（纯文本，未上传任何内容）。");
  });

  document.addEventListener("click", (event) => {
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
}

if (typeof document !== "undefined") boot();
