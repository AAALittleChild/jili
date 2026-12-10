/**
 * 检索管线：约束过滤 → BM25 词法召回 → 规则加权 → 融合排序 → 逐条解释。
 *
 * 每一分都来自可拆解的一项：
 *   lexical  词法相关度（BM25，按本次最高分归一化）
 *   rule     规则相关度（敏感等级 + 语义标签是否命中查询意图）
 *   attr     属性匹配度（年份 / 类型 / 大小等约束的满足比例）
 * 结果里带回 matchedTokens 与 reason，界面不需要再猜「它为什么排第一」。
 */
import { normalize, tokenize, expand, parseQuery } from "./text.js";
import { classify, TYPE_LABEL, LEVEL_WEIGHT } from "./rules.js";
import { buildIndex, bm25Score } from "./bm25.js";

/** 融合权重：默认以「词法命中」为重，规则与属性作为加分 */
export const WEIGHTS = { lexical: 0.65, rule: 0.25, attr: 0.1 };

/**
 * 把一条文件记录展开成可检索的 token 集合。
 * 除文件名外，位置、类型中文名、语义标签、敏感等级都参与召回——
 * 这是「搜视频」「搜财务」这类查询能命中的原因。
 */
function docTokens(file, meta) {
  return [
    ...tokenize(file.name ?? ""),
    ...tokenize(file.location ?? ""),
    ...tokenize(TYPE_LABEL[file.type] ?? ""),
    ...meta.tags.flatMap((tag) => tokenize(tag)),
    normalize(meta.level),
  ];
}

/** 规则相关度：等级本身给基础分，命中用户查询的语义类别再拉高 */
function ruleScore(meta, parsed) {
  const base = LEVEL_WEIGHT[meta.level] ?? 0;
  if (parsed.category && meta.tags.includes(parsed.category)) return Math.max(base, 0.9);
  return base;
}

/** 属性匹配度：只在查询真的带了约束时才有分 */
function attrScore(file, parsed) {
  const checks = [];
  if (parsed.year) checks.push(Number(String(file.modifiedAt).slice(0, 4)) === parsed.year);
  if (parsed.type) checks.push(file.type === parsed.type);
  if (parsed.minSizeKB) checks.push(file.sizeKB >= parsed.minSizeKB);
  if (parsed.maxSizeKB) checks.push(file.sizeKB <= parsed.maxSizeKB);
  if (checks.length === 0) return 0;
  return checks.filter(Boolean).length / checks.length;
}

/** 生成一句人话理由，界面直接展示 */
function buildReason(entry, note) {
  const bits = [];
  if (entry.matchedTokens.length > 0) {
    bits.push(`命中「${entry.matchedTokens.join("」「")}」`);
  } else if (entry.meta.tags.length > 0) {
    // 说清是哪一类标签把它带进来的，而不是一句含糊的「由规则带入」
    bits.push(`没有直接命中关键词，由语义标签「${entry.meta.tags.join("」「")}」带入`);
  } else {
    bits.push("没有直接命中关键词，由属性条件带入");
  }
  bits.push(
    entry.meta.rule
      ? `规则判定 ${entry.meta.level}（${entry.meta.rule}）`
      : `未命中敏感规则（${entry.meta.level}）`,
  );
  bits.push(`位置 ${entry.file.location}，修改于 ${entry.file.modifiedAt}`);
  if (note) bits.push(note);
  return bits.join("；");
}

/**
 * @param {object[]} files 文件记录（含 id/name/path/location/type/sizeKB/modifiedAt）
 * @param {string} query 自然语言查询
 * @param {{limit?:number}} [options]
 * @returns {{results:object[], stages:object[], note:string|null}}
 */
export function search(files, query, options = {}) {
  const limit = options.limit ?? 12;
  if (!normalize(query)) return { results: [], stages: [], note: null };

  const parsed = parseQuery(query);
  const terms = expand(tokenize(query));
  const list = Array.isArray(files) ? files : [];

  const metaOf = new Map(list.map((file) => [file.id, classify(file.name, file.path)]));

  const hardMatch = (file) => {
    if (parsed.year && Number(String(file.modifiedAt).slice(0, 4)) !== parsed.year) return false;
    if (parsed.type && file.type !== parsed.type) return false;
    if (parsed.minSizeKB && file.sizeKB < parsed.minSizeKB) return false;
    if (parsed.maxSizeKB && file.sizeKB > parsed.maxSizeKB) return false;
    return true;
  };

  const hasConstraint = Boolean(parsed.year || parsed.type || parsed.minSizeKB || parsed.maxSizeKB);
  let pool = list.filter(hardMatch);
  let note = null;

  // 失败模式：硬约束零命中时放宽为软约束，而不是给用户一片空白
  if (pool.length === 0 && hasConstraint) {
    pool = list.slice();
    note = "硬性条件没有命中任何文件，已放宽为软约束";
  }

  const tokenArr = new Map(pool.map((file) => [file.id, docTokens(file, metaOf.get(file.id))]));
  const tokenSet = new Map(pool.map((file) => [file.id, new Set(tokenArr.get(file.id))]));
  const index = buildIndex(pool.map((file) => ({ id: file.id, tokens: tokenArr.get(file.id) })));
  const lex = bm25Score(index, terms);
  const maxLex = Math.max(0, ...lex.values());

  const scored = pool
    .map((file) => {
      const meta = metaOf.get(file.id);
      const lexical = maxLex > 0 ? (lex.get(file.id) ?? 0) / maxLex : 0;
      const rule = ruleScore(meta, parsed);
      const attr = attrScore(file, parsed);
      const score = WEIGHTS.lexical * lexical + WEIGHTS.rule * rule + WEIGHTS.attr * attr;
      const entry = {
        file,
        meta,
        score,
        parts: { lexical, rule, attr },
        matchedTokens: terms.filter((term) => tokenSet.get(file.id).has(term)),
      };
      return entry;
    })
    // 只保留「真的相关」的结果：命中关键词，或命中查询指向的语义类别。
    // 仅靠敏感等级高不算相关——否则任何查询都会把所有 L4 文件倒出来。
    .filter(
      (entry) =>
        entry.parts.lexical > 0 ||
        Boolean(parsed.category && entry.meta.tags.includes(parsed.category)),
    )
    .sort((a, b) => b.score - a.score || b.file.sizeKB - a.file.sizeKB)
    .slice(0, limit)
    .map((entry) => ({ ...entry, reason: buildReason(entry, note) }));

  return {
    results: scored,
    stages: [
      { name: "属性过滤", in: list.length, out: pool.length },
      { name: "打分排序", in: pool.length, out: scored.length },
    ],
    note,
  };
}
