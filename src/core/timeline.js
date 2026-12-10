/**
 * 时间轴聚合：把文件按「年 → 月」归堆，并统计每月的等级分布。
 * 纯函数，不含任何渲染，便于在 Node 里测。
 */
import { classify } from "./rules.js";

const DATE_RE = /^(\d{4})-(\d{2})/;

/**
 * @param {object[]} files
 * @returns {{years: {year:number,count:number,months:{month:number,count:number,levels:Record<string,number>}[]}[], max:number, total:number}}
 */
export function buildTimeline(files) {
  const list = Array.isArray(files) ? files : [];
  const byYear = new Map();

  for (const file of list) {
    const matched = String(file?.modifiedAt ?? "").match(DATE_RE);
    if (!matched) continue;

    const year = Number(matched[1]);
    const month = Number(matched[2]);
    if (month < 1 || month > 12) continue;

    if (!byYear.has(year)) byYear.set(year, new Map());
    const months = byYear.get(year);
    if (!months.has(month)) months.set(month, { month, count: 0, levels: { L1: 0, L2: 0, L3: 0, L4: 0 } });

    const bucket = months.get(month);
    bucket.count += 1;
    const level = classify(file.name, file.path).level;
    bucket.levels[level] += 1;
  }

  const years = [...byYear.keys()]
    .sort((a, b) => a - b)
    .map((year) => {
      const months = [...byYear.get(year).values()].sort((a, b) => a.month - b.month);
      const count = months.reduce((sum, month) => sum + month.count, 0);
      return { year, count, months };
    });

  const max = years.reduce(
    (peak, year) => Math.max(peak, ...year.months.map((month) => month.count)),
    0,
  );

  return { years, max, total: years.reduce((sum, year) => sum + year.count, 0) };
}
