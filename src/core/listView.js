/**
 * 视图层的三个纯函数：筛选、排序、CSV。
 *
 * 边界很重要：
 *  - 这里**不参与检索打分**。筛选只是把已经算出来的结果再挑一遍，
 *    排序只在「得分相同/用户主动改」时改变呈现顺序；
 *  - 因此界面上必须写清「已按筛选条件过滤 N 条」，不能让人误以为是检索少给了结果。
 */

import { classifyFile } from "./rules.js";

export const LEVEL_ORDER = { L4: 4, L3: 3, L2: 2, L1: 1 };

export const SORT_LABELS = {
  score: "按相关度",
  size: "按大小",
  time: "按修改时间",
  level: "按敏感等级",
  name: "按文件名",
};

/** 空筛选器（任何维度都没选时表示不筛） */
export function emptyFilters() {
  return { levels: new Set(), types: new Set(), locations: new Set() };
}

export function hasFilters(filters) {
  if (!filters) return false;
  return filters.levels.size + filters.types.size + filters.locations.size > 0;
}

/** 取条目对应的文件对象：结果条目是 {file,...}，清单条目就是文件本身 */
function fileOf(entry) {
  return entry?.file ?? entry;
}

/** 条目可能带 meta，也可能只是原始文件对象——后者现算一次（classifyFile 自带缓存） */
function levelOf(entry) {
  const meta = entry?.meta ?? entry?.file?.meta;
  if (meta?.level) return meta.level;
  const file = fileOf(entry);
  return file ? classifyFile(file).level : "L1";
}

/**
 * @param {object[]} entries
 * @param {{levels:Set<string>, types:Set<string>, locations:Set<string>}} filters
 * @returns {object[]} 过滤后的条目（保持原顺序）
 */
export function applyFilters(entries, filters) {
  const list = Array.isArray(entries) ? entries : [];
  if (!hasFilters(filters)) return list.slice();

  return list.filter((entry) => {
    const file = fileOf(entry);
    if (!file) return false;
    if (filters.levels.size > 0 && !filters.levels.has(levelOf(entry))) return false;
    if (filters.types.size > 0 && !filters.types.has(file.type)) return false;
    if (filters.locations.size > 0 && !filters.locations.has(file.location ?? "")) return false;
    return true;
  });
}

/**
 * @param {object[]} entries
 * @param {"score"|"size"|"time"|"level"|"name"} mode
 * @returns {object[]} 新数组，不改入参
 */
export function sortEntries(entries, mode = "score") {
  const list = Array.isArray(entries) ? entries.slice() : [];
  const sizeOf = (entry) => Number(fileOf(entry)?.sizeKB ?? 0);
  const timeOf = (entry) => String(fileOf(entry)?.modifiedAt ?? "");
  const nameOf = (entry) => String(fileOf(entry)?.name ?? "");

  switch (mode) {
    case "size":
      return list.sort((a, b) => sizeOf(b) - sizeOf(a));
    case "time":
      // 时间格式统一为 YYYY-MM-DD HH:mm，字符串比较即时间顺序
      return list.sort((a, b) => timeOf(b).localeCompare(timeOf(a)));
    case "level":
      return list.sort(
        (a, b) =>
          (LEVEL_ORDER[levelOf(b)] ?? 0) - (LEVEL_ORDER[levelOf(a)] ?? 0) || sizeOf(b) - sizeOf(a),
      );
    case "name":
      return list.sort((a, b) => nameOf(a).localeCompare(nameOf(b), "zh"));
    default:
      // 相关度：得分降序，同分按大小降序（与原检索一致）
      return list.sort((a, b) => Number(b?.score ?? 0) - Number(a?.score ?? 0) || sizeOf(b) - sizeOf(a));
  }
}

/** 把当前筛选状态写成一句人能读的话，用于「已过滤 N 条」的说明 */
export function describeFilters(filters) {
  if (!hasFilters(filters)) return "";
  const bits = [];
  if (filters.levels.size > 0) bits.push(`等级 ${[...filters.levels].sort().join("/")}`);
  if (filters.types.size > 0) bits.push(`类型 ${[...filters.types].join("/")}`);
  if (filters.locations.size > 0) bits.push(`位置 ${[...filters.locations].join("/")}`);
  return bits.join(" · ");
}

/**
 * 按顶层目录统计扫描结果，用来和系统的文件数对账。
 * @param {object[]} files
 * @returns {{name:string, count:number}[]}
 */
export function countByLocation(files) {
  const map = new Map();
  for (const file of Array.isArray(files) ? files : []) {
    const name = file.location || "根目录";
    map.set(name, (map.get(name) ?? 0) + 1);
  }
  return [...map.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "zh"));
}

/** CSV 单元格转义：逗号、引号、换行都要包起来 */
function cell(value) {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * @param {{header:string[], rows:(string|number)[][]}} table
 * @returns {string} 带 UTF-8 BOM 的 CSV，Excel 直接打开不乱码
 */
export function toCsv({ header, rows }) {
  const lines = [header.map(cell).join(",")];
  for (const row of rows ?? []) lines.push(row.map(cell).join(","));
  return `\uFEFF${lines.join("\n")}\n`;
}

/**
 * 清单 / 结果的 CSV 表：只导出已经显示在界面上的事实，不额外算新数字。
 * @param {object[]} entries
 * @param {{withScore?:boolean, metaOf?:(file:object)=>object}} [options]
 */
export function filesToCsv(entries, options = {}) {
  const withScore = Boolean(options.withScore);
  const header = ["文件名", "类型", "敏感等级", "语义标签", "大小KB", "修改时间", "位置"];
  if (withScore) header.push("融合得分", "词法", "规则", "属性", "命中词");

  const rows = (Array.isArray(entries) ? entries : []).map((entry) => {
    const file = fileOf(entry) ?? {};
    const meta = entry?.meta ?? options.metaOf?.(file) ?? {};
    const row = [
      file.name ?? "",
      file.type ?? "",
      meta.level ?? "",
      (meta.tags ?? []).join(" "),
      file.sizeKB ?? "",
      file.modifiedAt ?? "",
      file.location ?? "",
    ];
    if (withScore) {
      row.push(
        Number(entry.score ?? 0).toFixed(3),
        Number(entry.parts?.lexical ?? 0).toFixed(2),
        Number(entry.parts?.rule ?? 0).toFixed(2),
        Number(entry.parts?.attr ?? 0).toFixed(2),
        (entry.matchedTokens ?? []).join(" "),
      );
    }
    return row;
  });

  return toCsv({ header, rows });
}
