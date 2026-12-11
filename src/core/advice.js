/**
 * 体检结论：把统计数字变成「事实 + 建议 + 证据」。
 *
 * 三条自我约束（对应路线图里「不建议做」的那些东西）：
 *  1. **不出总分**。分数一旦出现，就没人再看依据；这里只列事实。
 *  2. **每条建议必须带证据**。没有 ids 的建议不生成——说不清是哪几个文件的建议，就是空话。
 *  3. **不做处置承诺**。本项目不做删除、不做加密，所以建议只能是「去看看」，
 *     绝不写成「已加固 / 已清理」。
 */
import { classifyFile, TYPE_LABEL } from "./rules.js";
import { locationLabel } from "./place.js";

const DAY = 24 * 60 * 60 * 1000;

function daysAgo(modifiedAt, now) {
  const time = Date.parse(String(modifiedAt ?? "").replace(" ", "T"));
  if (Number.isNaN(time)) return null;
  return (now.getTime() - time) / DAY;
}

/**
 * @param {object[]} files
 * @param {{now?:Date, recentDays?:number}} [options]
 * @returns {{facts:object[], items:object[]}}
 */
export function buildAdvice(files, options = {}) {
  const now = options.now ?? new Date();
  const recentDays = options.recentDays ?? 30;
  const list = Array.isArray(files) ? files : [];

  const meta = list.map((file) => ({ file, meta: classifyFile(file) }));
  const byLevel = { L1: [], L2: [], L3: [], L4: [] };
  for (const item of meta) byLevel[item.meta.level].push(item);

  const byType = {};
  for (const { file } of meta) byType[file.type] = (byType[file.type] ?? 0) + 1;
  const topType = Object.entries(byType).sort((a, b) => b[1] - a[1])[0] ?? null;

  const largest = list.reduce((max, file) => (!max || file.sizeKB > max.sizeKB ? file : max), null);
  const newest = list.reduce((max, file) => {
    if (!max) return file;
    const a = Date.parse(String(file.modifiedAt ?? "").replace(" ", "T"));
    const b = Date.parse(String(max.modifiedAt ?? "").replace(" ", "T"));
    return a > b ? file : max;
  }, null);

  const facts = [
    { label: "文件总数", value: String(list.length) },
    { label: "L4 机密", value: String(byLevel.L4.length) },
    { label: "L3 敏感", value: String(byLevel.L3.length) },
    {
      label: "主要类型",
      value: topType ? `${TYPE_LABEL[topType[0]] ?? topType[0]}（${topType[1]} 个）` : "—",
    },
    { label: "最大文件", value: largest ? `${largest.name} · ${largest.sizeKB} KB` : "—" },
    { label: "最近修改", value: newest ? `${newest.modifiedAt}` : "—" },
  ];

  const items = [];
  const push = (level, text, evidence) => {
    if (evidence.length === 0) return; // 没有证据的建议不出现
    items.push({ level, text, ids: evidence.map((item) => item.file.id), names: evidence.slice(0, 3).map((item) => item.file.name) });
  };

  // 1. L4 里有落在「下载」这类易转发目录的
  const l4Download = byLevel.L4.filter((item) => locationLabel(item.file.location) === "下载");
  push(
    "high",
    `有 ${l4Download.length} 个 L4 文件在下载目录里，是最容易被误转发的位置，建议先确认是否需要移动`,
    l4Download,
  );

  // 2. L3/L4 最近新增
  const recentSensitive = [...byLevel.L4, ...byLevel.L3].filter((item) => {
    const age = daysAgo(item.file.modifiedAt, now);
    return age !== null && age >= 0 && age <= recentDays;
  });
  push("mid", `最近 ${recentDays} 天内有 ${recentSensitive.length} 个 L3/L4 文件发生变动，值得复核一遍`, recentSensitive.slice(0, 20));

  // 3. 验证码/截图类：用完即弃的东西留着最危险
  const captcha = list
    .filter((file) => /验证码|截图|captcha|screenshot/i.test(file.name ?? ""))
    .map((file) => ({ file }));
  push("mid", `有 ${captcha.length} 个截图/验证码类文件，这类内容过期后没有保留价值`, captcha.slice(0, 20));

  // 4. 备份/聊天记录：单个体积大、且往往包含全量隐私
  const backups = meta.filter((item) => item.meta.tags.includes("备份"));
  const backupSize = backups.reduce((sum, item) => sum + item.file.sizeKB, 0);
  if (backups.length > 0) {
    items.push({
      level: "info",
      text: `有 ${backups.length} 个备份/聊天记录类文件，合计约 ${Math.round(backupSize / 1024)} MB，单条泄露面比普通文件大`,
      ids: backups.map((item) => item.file.id),
      names: backups.slice(0, 3).map((item) => item.file.name),
    });
  }

  // 5. 类型过度集中 → 说明「只靠文件名」的风险
  if (topType && list.length >= 10 && topType[1] / list.length >= 0.6) {
    const sameType = meta.filter((item) => item.file.type === topType[0]);
    push(
      "info",
      `${Math.round((topType[1] / list.length) * 100)}% 的文件是同一类型，这类集合里文件名信息量低，适合用正文检索补足`,
      sameType.slice(0, 20),
    );
  }

  return { facts, items };
}
