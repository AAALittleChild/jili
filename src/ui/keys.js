/**
 * 键盘导航的纯逻辑：上下移动、环绕、空列表。
 * 抽出来是为了能在 Node 里测——键盘行为最容易在边界上出错。
 */

/**
 * 计算移动后的索引（环绕）。
 * @param {number} current 当前索引，-1 表示未选中
 * @param {number} delta +1 向下 / -1 向上
 * @param {number} length 列表长度
 * @returns {number} 新索引；空列表返回 -1
 */
export function nextIndex(current, delta, length) {
  if (!Number.isFinite(length) || length <= 0) return -1;
  if (!Number.isFinite(current) || current < 0) return delta > 0 ? 0 : length - 1;
  return (current + delta + length) % length;
}

/**
 * 列表变短后，把越界的选中项收回最后一项；列表为空时回到「未选中」。
 * @param {number} current
 * @param {number} length
 * @returns {number}
 */
export function clampIndex(current, length) {
  if (!Number.isFinite(length) || length <= 0) return -1;
  if (!Number.isFinite(current) || current < 0) return -1;
  return Math.min(current, length - 1);
}
