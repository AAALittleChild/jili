/**
 * 检索管线：约束过滤 → BM25 词法召回 → 规则加权 → 融合排序 → 逐条解释。
 *
 * 每一分都来自可拆解的一项：
 *   lexical  词法相关度（BM25，按本次最高分归一化）
 *   rule     规则相关度（敏感等级 + 语义标签是否命中查询意图）
 *   attr     属性匹配度（年份 / 类型 / 大小等约束的满足比例）
 * 结果里带回 matchedTokens 与 reason，界面不需要再猜「它为什么排第一」。
 */
import { normalize, tokenize, expand, parseQuery, classifyIntent } from "./text.js";
import { classifyFile, TYPE_LABEL, LEVEL_WEIGHT } from "./rules.js";
import { prepareDoc, indexFromPrepared, bm25Score } from "./bm25.js";
import { mergeParsed } from "./aiQuery.js";

/** 融合权重：默认以「词法命中」为重，规则与属性作为加分 */
export const WEIGHTS = { lexical: 0.65, rule: 0.25, attr: 0.1 };

/**
 * 把一条文件记录展开成可检索的 token 集合。
 * 除文件名外，位置、类型中文名、语义标签、敏感等级都参与召回——
 * 这是「搜视频」「搜财务」这类查询能命中的原因。
 * 传入正文时，正文 token 也进入索引（只取前若干词，控制成本）。
 */
function docTokens(file, meta, contentText = "") {
  return [
    ...tokenize(file.name ?? ""),
    ...tokenize(file.location ?? ""),
    // 目录语义同时入索引：搜「微信收到的合同」要靠这一层
    ...tokenize(file.locationLabel ?? ""),
    ...tokenize(TYPE_LABEL[file.type] ?? ""),
    ...meta.tags.flatMap((tag) => tokenize(tag)),
    normalize(meta.level),
    ...tokenize(contentText).slice(0, MAX_CONTENT_TOKENS),
  ];
}

/** 正文 token 的上限：够用即可，避免大文件把索引拖垮 */
const MAX_CONTENT_TOKENS = 400;

/**
 * 元数据 token 按文件对象缓存：检索时不必重复分词。
 * 校验用「等级 + 标签」逐项比对，不拼字符串——拼签名本身在 4000 文件下就是一笔可观开销。
 */
const baseTokenCache = new WeakMap();

function sameMeta(cached, meta) {
  if (cached.level !== meta.level) return false;
  if (cached.tags.length !== meta.tags.length) return false;
  for (let i = 0; i < meta.tags.length; i += 1) {
    if (cached.tags[i] !== meta.tags[i]) return false;
  }
  return true;
}

function baseTokensCached(file, meta) {
  const cached = baseTokenCache.get(file);
  if (cached && sameMeta(cached, meta)) return cached.tokens;

  const tokens = docTokens(file, meta);
  baseTokenCache.set(file, { level: meta.level, tags: meta.tags, tokens });
  return tokens;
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
  if (parsed.month) checks.push(Number(String(file.modifiedAt).slice(5, 7)) === parsed.month);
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
    const via = entry.contentHit ? "（含正文命中）" : "";
    bits.push(`命中「${entry.matchedTokens.join("」「")}」${via}`);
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

/** 约束的可读标签，用于「放宽 X 会多出 N 条」 */
const CONSTRAINT_LABELS = {
  year: (value) => `年份 ${value}`,
  month: (value) => `${value} 月`,
  type: (value) => `类型 ${TYPE_LABEL[value] ?? value}`,
  minSizeKB: (value) => `大于 ${value} KB`,
  maxSizeKB: (value) => `小于 ${value} KB`,
};

/**
 * 已准备文档的缓存：同一份文件数组 + 同一个正文容器时直接复用。
 * 这是 4000 文件下从「每次查询重建索引」变成「算一次」的关键。
 */
const preparedCache = new WeakMap();

/** 正文：支持 Map 或普通对象；没有就返回空串 */
function contentTextOf(file, contents) {
  if (!contents) return "";
  if (typeof contents.get === "function") return contents.get(file.id) ?? "";
  return contents[file.id] ?? "";
}

/** 预分词容器（id → string[]）读取：N1 持久化后只存词，没有原文 */
function contentTokensOf(file, contentTokens) {
  if (!contentTokens) return null;
  const value = typeof contentTokens.get === "function" ? contentTokens.get(file.id) : contentTokens[file.id];
  return Array.isArray(value) ? value : null;
}

/** 正文容器的廉价版本判据：Map 看 size，普通对象只能靠引用 */
function contentsVersion(contents) {
  if (!contents) return 0;
  return typeof contents.size === "number" ? contents.size : -1;
}

/**
 * 把文件集一次性准备成「元数据 + 正文 token + 词频 + 倒排」。
 * 结果按文件数组缓存，正文容器换了对象或大小变了才重算。
 */
function prepareDocs(list, contents, contentTokens = null) {
  const version = contentsVersion(contents);
  const tokenVersion = contentsVersion(contentTokens);
  const cached = preparedCache.get(list);
  if (
    cached &&
    cached.contentsRef === contents &&
    cached.contentVersion === version &&
    cached.contentTokensRef === contentTokens &&
    cached.contentTokensVersion === tokenVersion
  ) {
    return cached;
  }

  const metaOf = new Map();
  const tfDocs = new Map();
  const contentOnly = new Map();
  const tokenSet = new Map();
  const ready = [];

  for (const file of list) {
    const meta = classifyFile(file);
    metaOf.set(file.id, meta);

    const base = baseTokensCached(file, meta);
    // 两条入口，结果必须等价：
    //  - 有原文（本次会话刚抽过）→ 现场分词
    //  - 只有词（重启后从 IndexedDB 读回）→ 直接用预算好的 token
    // 原文优先：它是最新的；没有原文（例如重启后只读回词表）就用词表。
    // 注意空 Map 是 truthy，不能只看 contents 是否存在——
    // 否则"重开 App 只有词表"这条路径会被静默跳过。
    const text = contents ? contentTextOf(file, contents) : "";
    const stored = contentTokensOf(file, contentTokens);
    const extra = text
      ? tokenize(text).slice(0, MAX_CONTENT_TOKENS)
      : stored
        ? stored.slice(0, MAX_CONTENT_TOKENS)
        : [];
    const tokens = extra.length > 0 ? [...base, ...extra] : base;

    const baseSet = new Set(base);
    contentOnly.set(file.id, new Set(extra.filter((token) => !baseSet.has(token))));
    tokenSet.set(file.id, new Set(tokens));

    const doc = prepareDoc(file.id, tokens);
    tfDocs.set(file.id, doc);
    ready.push(doc);
  }

  const prepared = {
    contentsRef: contents,
    contentVersion: version,
    contentTokensRef: contentTokens,
    contentTokensVersion: tokenVersion,
    metaOf,
    tfDocs,
    contentOnly,
    tokenSet,
    // 全量索引带上 df / avgdl，无约束的查询直接命中
    index: indexFromPrepared(ready),
  };
  preparedCache.set(list, prepared);
  return prepared;
}

/**
 * 跑一次完整管线（不含反事实计算）。
 * @returns {{results:object[], stages:object[], note:string|null}}
 */
function execute(list, parsed, terms, limit, contents, contentTokens) {
  const prepared = prepareDocs(list, contents, contentTokens);
  const metaOf = prepared.metaOf;
  const hardMatch = (file) => {
    if (parsed.year && Number(String(file.modifiedAt).slice(0, 4)) !== parsed.year) return false;
    if (parsed.month && Number(String(file.modifiedAt).slice(5, 7)) !== parsed.month) return false;
    if (parsed.type && file.type !== parsed.type) return false;
    if (parsed.minSizeKB && file.sizeKB < parsed.minSizeKB) return false;
    if (parsed.maxSizeKB && file.sizeKB > parsed.maxSizeKB) return false;
    return true;
  };

  const hasConstraint = Boolean(
    parsed.year || parsed.month || parsed.type || parsed.minSizeKB || parsed.maxSizeKB,
  );
  let pool = list.filter(hardMatch);
  let note = null;

  // 失败模式：硬约束零命中时放宽为软约束，而不是给用户一片空白
  if (pool.length === 0 && hasConstraint) {
    pool = list.slice();
    note = "硬性条件没有命中任何文件，已放宽为软约束";
  }

  // 元数据 token 与正文 token 已在 prepareDocs 里分开记好，这里不再重算

  // 「2026年」「2026年6月」这类只含数字的日期查询：不要求命中关键词
  const keywords = Array.isArray(parsed.keywords) ? parsed.keywords : [];
  const numericOnly = keywords.length > 0 && keywords.every((word) => /^\d+$/.test(word));
  const onlyDate = numericOnly && Boolean(parsed.year || parsed.month);

  // 无约束 → 直接复用整份索引；有约束 → 只对子集重算 df，文档词频仍是缓存的
  const index =
    pool.length === list.length
      ? prepared.index
      : indexFromPrepared(pool.map((file) => prepared.tfDocs.get(file.id)));
  const lex = bm25Score(index, terms);
  const maxLex = Math.max(0, ...lex.values());

  const entries = pool.map((file) => {
    const meta = metaOf.get(file.id);
    const lexical = maxLex > 0 ? (lex.get(file.id) ?? 0) / maxLex : 0;
    const rule = ruleScore(meta, parsed);
    const attr = attrScore(file, parsed);
    const score = WEIGHTS.lexical * lexical + WEIGHTS.rule * rule + WEIGHTS.attr * attr;
    const matchedTokens = terms.filter((term) => prepared.tokenSet.get(file.id).has(term));
    const onlyContent = prepared.contentOnly.get(file.id) ?? new Set();
    return {
      file,
      meta,
      score,
      parts: { lexical, rule, attr },
      matchedTokens,
      // 命中的词里只要有一个只出现在正文中，就说明这条是正文命中
      contentHit: matchedTokens.some((term) => onlyContent.has(term)),
    };
  });

  // 只保留「真的相关」的结果：命中关键词，或命中查询指向的语义类别。
  // 仅靠敏感等级高不算相关——否则任何查询都会把所有 L4 文件倒出来。
  // 例外：纯日期查询（如「2026年」「2026年6月」）本来就以时间作为唯一条件，
  // 此时约束本身就是选择依据，不该再要求命中关键词。
  const kept = entries.filter(
    (entry) =>
      onlyDate ||
      entry.parts.lexical > 0 ||
      Boolean(parsed.category && entry.meta.tags.includes(parsed.category)),
  );

  const scored = kept
    .sort((a, b) => b.score - a.score || b.file.sizeKB - a.file.sizeKB)
    .slice(0, limit)
    .map((entry) => ({ ...entry, reason: buildReason(entry, note) }));

  return {
    results: scored,
    stages: [
      { name: "查询解析", detail: describeParsed(parsed) },
      { name: "扩展词", detail: terms.join(" ") || "（无）" },
      { name: "属性过滤", in: list.length, out: pool.length },
      { name: "相关性过滤", in: pool.length, out: kept.length },
      { name: "排序截断", in: kept.length, out: scored.length },
    ],
    note,
  };
}

/** 把解析出的结构化条件写成一句人话，供「检索过程」展示 */
function describeParsed(parsed) {
  const bits = [];
  if (parsed.year) bits.push(`年份 ${parsed.year}`);
  if (parsed.month) bits.push(`${parsed.month} 月`);
  if (parsed.type) bits.push(`类型 ${TYPE_LABEL[parsed.type] ?? parsed.type}`);
  if (parsed.category) bits.push(`类别 ${parsed.category}`);
  if (parsed.minSizeKB) bits.push(`大于 ${parsed.minSizeKB} KB`);
  if (parsed.maxSizeKB) bits.push(`小于 ${parsed.maxSizeKB} KB`);
  return bits.length > 0 ? bits.join(" · ") : "无结构化条件（纯关键词）";
}

/**
 * 反事实：哪个约束去掉之后会多出结果，多出几条。
 * 这是「为什么不在」那一半的解释——用户最需要、竞品最缺。
 */
function buildAlternatives(list, parsed, terms, limit, baseCount, contents, contentTokens) {
  const out = [];
  for (const key of ["year", "month", "type", "minSizeKB", "maxSizeKB"]) {
    if (!parsed[key]) continue;
    const relaxed = { ...parsed, [key]: null };
    const extra = execute(list, relaxed, terms, limit, contents, contentTokens).results.length - baseCount;
    if (extra > 0) out.push({ drop: key, label: CONSTRAINT_LABELS[key](parsed[key]), extra });
  }
  return out.sort((a, b) => b.extra - a.extra);
}

/**
 * 索引可视化：这批文件里哪些词最能区分文件。
 *
 * 取词口径与检索完全一致（同名同路径同标签），否则"可视化"会变成另一套解释。
 * @param {object[]} files
 * @param {{limit?:number, contents?:Map<string,string>|Record<string,string>}} [options]
 * @returns {{total:number, avgdl:number, vocabulary:number, frequent:object[], discriminative:object[]}}
 */
export function buildLexicon(files, options = {}) {
  const limit = options.limit ?? 12;
  const list = Array.isArray(files) ? files : [];
  const prepared = prepareDocs(list, options.contents ?? null);
  const { index } = prepared;

  const rows = [];
  for (const [term, df] of index.df) {
    const idf = Math.log(1 + (index.total - df + 0.5) / (df + 0.5));
    rows.push({ term, df, idf });
  }

  const byFreq = [...rows].sort((a, b) => b.df - a.df || a.term.localeCompare(b.term)).slice(0, limit);
  // 只出现一次的词的 idf 最高，但对"区分"没意义，所以要求至少命中两个文件
  const byIdf = rows
    .filter((row) => row.df >= 2)
    .sort((a, b) => b.idf - a.idf || a.term.localeCompare(b.term))
    .slice(0, limit);

  return {
    total: index.total,
    avgdl: index.avgdl,
    vocabulary: index.df.size,
    frequent: byFreq,
    discriminative: byIdf,
  };
}

/**
 * @param {object[]} files 文件记录（含 id/name/path/location/type/sizeKB/modifiedAt）
 * @param {string} query 自然语言查询
 * @param {{limit?:number, ignore?:string[], contents?:Map<string,string>|Record<string,string>}} [options]
 *   contents 是「文件 id → 正文」，传了才参与检索；不传就只搜元数据。
 * @returns {{results:object[], alternatives:object[], stages:object[], note:string|null}}
 */
export function search(files, query, options = {}) {
  const limit = options.limit ?? 12;
  const ignore = new Set(Array.isArray(options.ignore) ? options.ignore : []);
  const contents = options.contents ?? null;
  const contentTokens = options.contentTokens ?? null;
  if (!normalize(query)) return { results: [], alternatives: [], stages: [], note: null };

  const parsed = parseQuery(query);
  // A 层：模型解析出的条件（可选）。只覆盖条件字段，不改变召回与排序逻辑。
  const merged = options.aiParsed ? mergeParsed(parsed, options.aiParsed) : parsed;
  // 供界面上的「放宽 X」标签使用：单次跳过某个约束，不改写用户输入的查询
  for (const key of ignore) {
    if (key in merged) merged[key] = null;
  }
  const terms = expand(tokenize(query));
  const list = Array.isArray(files) ? files : [];

  const base = execute(list, merged, terms, limit, contents, contentTokens);
  const alternatives = buildAlternatives(list, merged, terms, limit, base.results.length, contents, contentTokens);

  // 意图只写进「检索过程」的第一步，不参与打分：说出来的和跑出来的必须是同一件事
  const intent = classifyIntent(query);
  const intentStage = {
    name: "意图识别",
    detail: `${intent.label}${intent.hits.length > 0 ? `（依据：${intent.hits.join(" / ")}）` : "（无明确线索，按找文件处理）"}`,
  };

  return { ...base, alternatives, intent, stages: [intentStage, ...base.stages] };
}
