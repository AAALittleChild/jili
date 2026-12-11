/**
 * 可复现快照：把「评测集 + 查询 + 逐条名次 + 指标 + 指纹」打成一份 JSON。
 *
 * 解决两个问题：
 *  1. 评审/答辩能拿这份文件复跑，证明 1.00 不是一次性跑出来的；
 *  2. 账本里的「冻结评测集」从此有实体——这份 JSON 可登记为证据工件，
 *     改评测集就会改指纹，署名口径才有意义。
 *
 * 用法：node scripts/snapshot.mjs [输出路径]
 * 默认输出：docs/eval-14q-v1.snapshot.json
 */
import { writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { search, rankOf, recallAtK, meanReciprocalRank } from "../src/core/index.js";
import { SAMPLE_FILES } from "../src/core/sample.js";
import { EVAL_SET_ID, evalCases } from "../src/core/evalset.js";
import { VERSION } from "../src/version.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = process.argv[2] ? resolve(process.argv[2]) : join(ROOT, "docs", "eval-14q-v1.snapshot.json");

const sha256 = (text) => createHash("sha256").update(text).digest("hex");

/** 字段顺序固定，保证同样的输入永远得到同样的指纹 */
const dataset = SAMPLE_FILES.map((file) => ({
  id: file.id ?? file.name,
  name: file.name,
  type: file.type,
  sizeKB: file.sizeKB,
  modifiedAt: file.modifiedAt,
  location: file.location ?? "",
})).sort((a, b) => String(a.id).localeCompare(String(b.id)));

const datasetSha = sha256(JSON.stringify(dataset));

const cases = evalCases();
const rows = [];
const engineRanks = [];
const baselineRanks = [];

function baselineResults(query) {
  const needle = query.trim().toLowerCase();
  return SAMPLE_FILES.filter((file) => file.name.toLowerCase().includes(needle))
    .sort((a, b) => b.sizeKB - a.sizeKB)
    .map((file) => ({ file }));
}

for (const { query, expect } of cases) {
  const engine = search(SAMPLE_FILES, query);
  const engineRank = rankOf(engine.results, expect);
  const baselineRank = rankOf(baselineResults(query), expect);
  engineRanks.push(engineRank);
  baselineRanks.push(baselineRank);
  rows.push({
    query,
    expect,
    engine_rank: engineRank,
    baseline_rank: baselineRank,
    top: engine.results[0]?.file?.name ?? null,
    intent: engine.intent?.intent ?? null,
  });
}

const metrics = {
  engine: {
    hits: engineRanks.filter((rank) => rank > 0).length,
    n: engineRanks.length,
    recall_at_5: recallAtK(engineRanks, 5),
    mrr: meanReciprocalRank(engineRanks),
  },
  baseline: {
    hits: baselineRanks.filter((rank) => rank > 0).length,
    n: baselineRanks.length,
    recall_at_5: recallAtK(baselineRanks, 5),
    mrr: meanReciprocalRank(baselineRanks),
  },
};

const snapshot = {
  eval_set_id: EVAL_SET_ID,
  schema: "jiili-eval-snapshot/1",
  generated_at: new Date().toISOString(),
  code_version: VERSION,
  dataset: {
    n_files: dataset.length,
    n_queries: cases.length,
    files: dataset,
    dataset_sha256: datasetSha,
  },
  queries: rows,
  metrics,
  reproduce: "node scripts/snapshot.mjs && node scripts/evaluate.mjs",
  note: "小样本自建评测集，结论不可外推到真实场景；指标是否可用于正式口径以台账核准状态为准。",
};

// 自校验指纹：改一个字节，指纹就变
snapshot.snapshot_sha256 = sha256(JSON.stringify({ ...snapshot, snapshot_sha256: undefined }));

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");

const check = sha256(JSON.stringify({ ...JSON.parse(readFileSync(OUT, "utf8")), snapshot_sha256: undefined }));
if (check !== snapshot.snapshot_sha256) {
  console.error("✗ 快照自校验失败：写入后指纹不一致");
  process.exit(1);
}

console.log(`✔ 快照已写出：${OUT}`);
console.log(`  评测集 ${EVAL_SET_ID} · ${dataset.length} 文件 / ${cases.length} 查询`);
console.log(`  数据集指纹 ${datasetSha.slice(0, 16)}…`);
console.log(`  快照指纹   ${snapshot.snapshot_sha256.slice(0, 16)}…`);
console.log(`  指标 Recall@5 ${metrics.engine.recall_at_5.toFixed(2)} · MRR ${metrics.engine.mrr.toFixed(2)}`);
