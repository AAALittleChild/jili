/**
 * 评测脚本：对比「文件名匹配基线」与「迹理检索管线」。
 *
 * 用法：node scripts/evaluate.mjs  （会同时写出 docs/EVALUATION.md）
 *
 * 说明：这是 14 条人工标注查询的小样本自测，不是公开基准。
 * 写出来是为了让「检索变好了」有数字可依，而不是靠感觉。
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { search, rankOf, recallAtK, meanReciprocalRank } from "../src/core/index.js";
import { SAMPLE_FILES } from "../src/core/sample.js";
import { EVAL_SET_ID, evalCases } from "../src/core/evalset.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const CASES = evalCases();

/** 基线：只看文件名是否包含查询词，按大小排序 */
function baselineResults(query) {
  const needle = query.trim().toLowerCase();
  return SAMPLE_FILES.filter((file) => file.name.toLowerCase().includes(needle))
    .sort((a, b) => b.sizeKB - a.sizeKB)
    .map((file) => ({ file }));
}

const rows = [];
const engineRanks = [];
const baselineRanks = [];

for (const { query, expect } of CASES) {
  const engine = search(SAMPLE_FILES, query);
  const engineRank = rankOf(engine.results, expect);
  const baselineRank = rankOf(baselineResults(query), expect);

  engineRanks.push(engineRank);
  baselineRanks.push(baselineRank);
  rows.push({ query, expect, engineRank, baselineRank, top: engine.results[0]?.file?.name ?? "—" });
}

const engineScore = {
  recall: recallAtK(engineRanks, 5),
  mrr: meanReciprocalRank(engineRanks),
  hits: engineRanks.filter((rank) => rank > 0).length,
};
const baselineScore = {
  recall: recallAtK(baselineRanks, 5),
  mrr: meanReciprocalRank(baselineRanks),
  hits: baselineRanks.filter((rank) => rank > 0).length,
};

const fmt = (value) => value.toFixed(2);
const tableRows = rows
  .map((row) => `| ${row.query} | ${row.expect} | ${row.baselineRank || "—"} | ${row.engineRank || "—"} |`)
  .join("\n");

const markdown = `# 检索效果自测

> 生成时间：${new Date().toISOString().slice(0, 19).replace("T", " ")}
> 数据：内置示例集（${SAMPLE_FILES.length} 个文件）、${CASES.length} 条人工标注查询
> 评测集：${EVAL_SET_ID}（唯一来源见 src/core/evalset.js，快照由 npm run snapshot 生成）
> 重新生成：\`node scripts/evaluate.mjs\`

## 汇总

| 方案 | 命中数 | Recall@5 | MRR |
|---|---|---|---|
| 基线：文件名包含查询词 | ${baselineScore.hits}/${CASES.length} | ${fmt(baselineScore.recall)} | ${fmt(baselineScore.mrr)} |
| 迹理：分词 + 同义扩展 + 规则 + BM25 + 属性过滤 | ${engineScore.hits}/${CASES.length} | ${fmt(engineScore.recall)} | ${fmt(engineScore.mrr)} |

## 逐条结果

| 查询 | 期望文件 | 基线上排名 | 迹理上的排名 |
|---|---|---|---|
${tableRows}

## 怎么看这两个数字

- **Recall@5**：期望文件出现在前 5 名的比例。基线只能做字面匹配，遇到「找工作用的简历」这种就完全失效。
- **MRR**：命中位置的平均倒数。它比 Recall 更严格——把结果从第 3 名提到第 1 名也算进步。

## 局限（必须说明）

- 只有 ${CASES.length} 条查询、${SAMPLE_FILES.length} 个文件，**样本很小**，不能外推到真实场景
- 查询与标注都是自己写的，**存在迎合自家规则的风险**
- 这份自测只回答「有没有把期望文件排上来」，不评估答案质量与解释质量
`;

mkdirSync(join(ROOT, "docs"), { recursive: true });
writeFileSync(join(ROOT, "docs/EVALUATION.md"), markdown, "utf8");

console.log(`基线   Recall@5 ${fmt(baselineScore.recall)}  MRR ${fmt(baselineScore.mrr)}  (${baselineScore.hits}/${CASES.length})`);
console.log(`迹理   Recall@5 ${fmt(engineScore.recall)}  MRR ${fmt(engineScore.mrr)}  (${engineScore.hits}/${CASES.length})`);
console.log(`已写出 docs/EVALUATION.md`);
