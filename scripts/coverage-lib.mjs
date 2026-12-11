/**
 * 覆盖率统计的纯函数部分（便于测试）。
 *
 * 用 Node 自带的 V8 覆盖率（NODE_V8_COVERAGE），不引入任何依赖。
 */

/** 合并区间：把重叠的 [start, end) 合成不重叠的几段 */
export function mergeRanges(ranges) {
  const sorted = (Array.isArray(ranges) ? ranges : [])
    .filter((range) => range && Number.isFinite(range.start) && Number.isFinite(range.end) && range.end > range.start)
    .sort((a, b) => a.start - b.start);

  const merged = [];
  for (const range of sorted) {
    const last = merged[merged.length - 1];
    if (last && range.start <= last.end) {
      last.end = Math.max(last.end, range.end);
    } else {
      merged.push({ start: range.start, end: range.end });
    }
  }
  return merged;
}

/**
 * 单个脚本的覆盖率。
 *
 * V8 的区间是**嵌套**的：外层函数整段 count>0，但里面某个未执行的块会有 count=0
 * 的子区间。所以不能只看外层——必须取"覆盖该位置的最内层区间"的计数，
 * 否则会把完全没跑过的分支也算成覆盖（那样人人都是 100%）。
 *
 * @param {{functions?: {ranges: {startOffset:number,endOffset:number,count:number}[]}[]}} script
 * @param {number} [sourceLength]
 * @returns {{total:number, covered:number, ratio:number}}
 */
export function coverageOfScript(script, sourceLength = 0) {
  const ranges = [];
  for (const fn of script?.functions ?? []) {
    for (const range of fn?.ranges ?? []) {
      if (Number.isFinite(range?.startOffset) && Number.isFinite(range?.endOffset) && range.endOffset > range.startOffset) {
        ranges.push({ start: range.startOffset, end: range.endOffset, count: Number(range.count) || 0 });
      }
    }
  }

  const totalEnd = sourceLength || Math.max(0, ...ranges.map((range) => range.end));
  if (totalEnd === 0 || ranges.length === 0) return { total: totalEnd, covered: 0, ratio: 0 };

  // 边界点：所有区间的起止
  const points = [...new Set(ranges.flatMap((range) => [range.start, range.end]))]
    .filter((point) => point >= 0 && point <= totalEnd)
    .sort((a, b) => a - b);

  ranges.sort((a, b) => a.start - b.start || b.end - a.end);

  let covered = 0;
  let index = 0;
  const active = [];

  for (let i = 0; i < points.length - 1; i += 1) {
    const from = points[i];
    const to = points[i + 1];

    while (index < ranges.length && ranges[index].start <= from) {
      active.push(ranges[index]);
      index += 1;
    }
    // 已经结束的区间移出
    for (let k = active.length - 1; k >= 0; k -= 1) {
      if (active[k].end <= from) active.splice(k, 1);
    }

    // 最内层 = 起点最晚的那个
    let innermost = null;
    for (const range of active) {
      if (range.start <= from && range.end >= to) {
        if (!innermost || range.start > innermost.start) innermost = range;
      }
    }

    if (innermost && innermost.count > 0) covered += to - from;
  }

  const safeCovered = Math.max(0, Math.min(covered, totalEnd));
  return { total: totalEnd, covered: safeCovered, ratio: safeCovered / totalEnd };
}

/**
 * 汇总多个脚本。
 * @param {{total:number, covered:number}[]} list
 */
export function summarize(list) {
  const total = list.reduce((sum, item) => sum + item.total, 0);
  const covered = list.reduce((sum, item) => sum + item.covered, 0);
  return { total, covered, ratio: total === 0 ? 0 : covered / total };
}
