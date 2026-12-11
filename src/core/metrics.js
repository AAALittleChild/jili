/**
 * 检索指标：Recall@K 与 MRR。
 *
 * 抽成纯函数是为了能被测试——这两个数字一旦算错，整张评测表就成了装饰。
 */

/**
 * 目标文件在结果里的名次（1 开始）；没命中返回 0。
 * @param {object[]} results search() 的 results
 * @param {string} expectedName 期望的文件名
 * @returns {number}
 */
export function rankOf(results, expectedName) {
  const list = Array.isArray(results) ? results : [];
  for (let i = 0; i < list.length; i += 1) {
    if (list[i]?.file?.name === expectedName) return i + 1;
  }
  return 0;
}

/**
 * Recall@K：前 K 名里命中就算 1。
 * @param {number[]} ranks 每条查询的名次（0 表示没命中）
 * @param {number} [k]
 * @returns {number} 0–1
 */
export function recallAtK(ranks, k = 5) {
  const list = Array.isArray(ranks) ? ranks : [];
  if (list.length === 0) return 0;
  const hits = list.filter((rank) => rank > 0 && rank <= k).length;
  return hits / list.length;
}

/**
 * MRR：命中名次的倒数取平均；没命中记 0。
 * @param {number[]} ranks
 * @returns {number} 0–1
 */
export function meanReciprocalRank(ranks) {
  const list = Array.isArray(ranks) ? ranks : [];
  if (list.length === 0) return 0;
  const sum = list.reduce((acc, rank) => acc + (rank > 0 ? 1 / rank : 0), 0);
  return sum / list.length;
}
