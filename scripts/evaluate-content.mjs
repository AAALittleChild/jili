/**
 * 乱命名评测：证明「文件名没信息时，靠内容还能命中」。
 *
 * 用法：node scripts/evaluate-content.mjs  （写出 docs/EVALUATION-CONTENT.md）
 *
 * 两个臂：
 *  - 基线：只拿文件名做子串匹配（等价于手机系统搜索的做法）
 *  - 迹理：把内容（模拟 OCR / 正文）灌进检索管线
 * 这样差值直接对应新主线的命题，而不是"我们换了个查询方式"。
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { search, rankOf, recallAtK, meanReciprocalRank } from "../src/core/index.js";
import { CONTENT_EVAL_ID, MESSY_FILES, messyContents, messyCases } from "../src/core/evalsetMessy.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const CASES = messyCases();
const CONTENTS = messyContents();

/** 基线：手机系统搜索的做法——文件名里含查询词才算命中 */
function baselineResults(query) {
  const needle = query.trim().toLowerCase();
  return MESSY_FILES.filter((file) => file.name.toLowerCase().includes(needle)).map((file) => ({ file }));
}

const rows = [];
const engineRanks = [];
const baselineRanks = [];

for (const { query, expect } of CASES) {
  const engine = search(MESSY_FILES, query, { contents: CONTENTS });
  const engineRank = rankOf(engine.results, expect);
  const baselineRank = rankOf(baselineResults(query), expect);

  engineRanks.push(engineRank);
  baselineRanks.push(baselineRank);
  rows.push({
    query,
    expect,
    engineRank,
    baselineRank,
    hit: engine.results[0]?.file?.name === expect,
    tokens: engine.results[0]?.matchedTokens ?? [],
  });
}

const score = (ranks) => ({
  recall: recallAtK(ranks, 5),
  mrr: meanReciprocalRank(ranks),
  hits: ranks.filter((rank) => rank > 0).length,
});

const engineScore = score(engineRanks);
const baselineScore = score(baselineRanks);
const exact = rows.filter((row) => row.hit).length;

const fmt = (value) => value.toFixed(2);
const tableRows = rows
  .map(
    (row) =>
      `| ${row.query} | ${row.expect} | ${row.baselineRank || "—"} | ${row.engineRank || "—"} | ${row.tokens.join(" / ") || "—"} |`,
  )
  .join("\n");

const markdown = `# 乱命名检索自测（内容命中）

> 生成时间：${new Date().toISOString().slice(0, 19).replace("T", " ")}
> 评测集：${CONTENT_EVAL_ID}（唯一来源见 \`src/core/evalsetMessy.js\`）
> 数据：${MESSY_FILES.length} 个乱命名文件、${CASES.length} 条内容型查询
> 重新生成：\`node scripts/evaluate-content.mjs\`

## 为什么另建一套

旧的 \`eval-14q@v1\` 里文件名本身含查询词（\`身份证_正面.jpg\`），测的是"文件名检索"。
新主线要回答的是：**文件名完全没有信息时，靠内容还能不能命中**。这是另一道题。

## 汇总

| 方案 | 命中数 | Recall@5 | MRR | Top-1 精确命中 |
|---|---|---|---|---|
| 基线：文件名子串匹配（手机系统搜索的做法） | ${baselineScore.hits}/${CASES.length} | ${fmt(baselineScore.recall)} | ${fmt(baselineScore.mrr)} | ${rows.filter((row) => row.baselineRank === 1).length}/${CASES.length} |
| 迹理：内容入索引 + 分词/扩展/BM25/属性过滤 | ${engineScore.hits}/${CASES.length} | ${fmt(engineScore.recall)} | ${fmt(engineScore.mrr)} | ${exact}/${CASES.length} |

## 逐条结果

| 查询 | 期望文件（乱名） | 基线上排名 | 迹理上的排名 | 迹理给出的命中词 |
|---|---|---|---|---|
${tableRows}

## 必须说明的局限

- **内容文本是人工撰写的"模拟 OCR / 正文"**，不是真机 OCR 输出。
  这套数字验证的是"内容进了索引后能不能被语义词召回"，**不验证 OCR 识别率**。
- 只有 ${CASES.length} 条查询 / ${MESSY_FILES.length} 个文件，样本小，不能外推。
- 查询与标注都是自己写的，存在迎合自家规则的风险。
- 基线刻意选得很弱（子串匹配），它的作用是说明"文件名这条路走不通"，不是和成熟产品比。
- 真机 OCR 的实际效果，只有 M1 真机验证能回答。
`;

mkdirSync(join(ROOT, "docs"), { recursive: true });
writeFileSync(join(ROOT, "docs/EVALUATION-CONTENT.md"), markdown, "utf8");

console.log(`基线   Recall@5 ${fmt(baselineScore.recall)}  MRR ${fmt(baselineScore.mrr)}  (${baselineScore.hits}/${CASES.length})`);
console.log(`迹理   Recall@5 ${fmt(engineScore.recall)}  MRR ${fmt(engineScore.mrr)}  (${engineScore.hits}/${CASES.length}，Top-1 ${exact}/${CASES.length})`);
console.log("已写出 docs/EVALUATION-CONTENT.md");

for (const row of rows) {
  if (row.engineRank === 0) console.log(`  ✘ 未命中：${row.query} → ${row.expect}`);
}
