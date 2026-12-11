/**
 * 分批计划：把「要处理多少文件」摊成可展示进度的批次。
 *
 * 抽成纯函数的原因：这批逻辑要处理上限、余数、空集合三种边界，
 * 放在 UI 里就只能靠手点了才知道对不对。
 */

/**
 * @param {number} total 待处理总数
 * @param {number} batchSize 每批多少
 * @param {number} [cap] 本次最多处理多少（超出部分留给下次）
 * @returns {{limit:number, batches:number[][], deferred:number}}
 *   limit: 实际会处理的数量；batches: [[0,200],[200,400]...]；
 *   deferred: 因为 cap 而这次不处理的数量
 */
export function planBatches(total, batchSize, cap = Infinity) {
  const count = Math.max(0, Math.floor(Number(total) || 0));
  const size = Math.max(1, Math.floor(Number(batchSize) || 1));
  const max = Number.isFinite(cap) ? Math.max(0, Math.floor(cap)) : count;

  const limit = Math.min(count, max);
  const batches = [];
  for (let start = 0; start < limit; start += size) {
    batches.push([start, Math.min(start + size, limit)]);
  }

  return { limit, batches, deferred: count - limit };
}
