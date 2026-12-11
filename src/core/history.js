/**
 * 搜索历史：纯函数，便于测试与复用。
 *
 * 规则：去重、最近一次排最前、空查询忽略、数量有上限。
 */

export const HISTORY_LIMIT = 8;

/**
 * @param {string[]} list 现有历史
 * @param {string} query 新查询
 * @param {number} [limit]
 * @returns {string[]} 新数组（不修改入参）
 */
export function addHistory(list, query, limit = HISTORY_LIMIT) {
  const text = String(query ?? "").trim();
  const base = Array.isArray(list)
    ? list.filter((item) => typeof item === "string" && item.trim() !== "")
    : [];

  if (!text) return base.slice(0, Math.max(1, limit));

  const rest = base.filter((item) => item !== text);
  return [text, ...rest].slice(0, Math.max(1, limit));
}

/**
 * 从任意输入里清洗出历史数组（用于读取 localStorage）。
 * @param {unknown} value
 * @param {number} [limit]
 * @returns {string[]}
 */
export function normalizeHistory(value, limit = HISTORY_LIMIT) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => typeof item === "string" && item.trim() !== "")
    .map((item) => item.trim())
    .filter((item, index, array) => array.indexOf(item) === index)
    .slice(0, Math.max(1, limit));
}
