/**
 * 相似文件：拿一个文件当"查询"，找内容相近的其他文件。
 *
 * 用词频向量算余弦相似度，并同时返回「共同命中了哪些词」——
 * 和检索一样，结论必须能解释。
 */
import { tokenize } from "./text.js";
import { classify, TYPE_LABEL } from "./rules.js";

/** 分词结果按文件对象缓存：大目录下键盘上下移动时不必每次重算 */
const tokenCache = new WeakMap();

/** 正文参与相似度时，每个文件最多取多少个词（控制成本） */
export const MAX_SIMILAR_CONTENT_TOKENS = 200;

/** 把文件展开成词频向量：文件名、位置、类型、语义标签，以及（可选）正文 */
function tokensOf(file, content = "") {
  if (file && typeof file === "object") {
    const cached = tokenCache.get(file);
    // 正文变了要重算：否则抽完正文再点相似文件，看到的还是旧结果
    if (cached && cached.content === content) return cached.tokens;
  }

  const meta = classify(file?.name ?? "", file?.path ?? "");
  const tokens = [
    ...tokenize(file?.name ?? ""),
    ...tokenize(file?.location ?? ""),
    ...tokenize(TYPE_LABEL[file?.type] ?? ""),
    ...meta.tags.flatMap((tag) => tokenize(tag)),
    ...tokenize(content).slice(0, MAX_SIMILAR_CONTENT_TOKENS),
  ];

  if (file && typeof file === "object") tokenCache.set(file, { content, tokens });
  return tokens;
}

function toVector(tokens) {
  const vector = new Map();
  for (const token of tokens) vector.set(token, (vector.get(token) ?? 0) + 1);
  return vector;
}

/**
 * 文档频率：有多少个文件出现过这个词。
 * 用来给「人人都有的词」降权，给「罕见的词」升权。
 */
function documentFrequency(list, contentOf) {
  const df = new Map();
  for (const file of list) {
    for (const token of new Set(tokensOf(file, contentOf(file)))) {
      df.set(token, (df.get(token) ?? 0) + 1);
    }
  }
  return df;
}

/**
 * 平滑 IDF：log(1 + N / df)。
 * 不直接用 log(N/df) 是因为只有 2 个文件时它会退化成 0/1 的硬分界。
 */
function idfOf(df, total) {
  return Math.log(1 + total / Math.max(1, df));
}

/**
 * 按 IDF 给词频加权：常见词（如「文件」「下载」）权重被压下去。
 * lowInfo 里的词（类型、位置）再额外乘一个很小的系数——
 * 否则「同目录 + 同类型」就能刷到 0.4 分，看着像很相似，其实什么也没说。
 */
function weightedVector(vector, df, total, lowInfo) {
  const weighted = new Map();
  for (const [token, count] of vector) {
    const idf = idfOf(df.get(token) ?? 1, total);
    const factor = lowInfo?.has(token) ? LOW_INFO_WEIGHT : 1;
    const value = count * idf * factor;
    if (value > 0) weighted.set(token, value);
  }
  return weighted;
}

/** 类型/位置这类词的计分权重（只保留一点，用于同目录内排序） */
const LOW_INFO_WEIGHT = 0.15;

function norm(vector) {
  let sum = 0;
  for (const value of vector.values()) sum += value * value;
  return Math.sqrt(sum);
}

function cosine(a, b) {
  const normA = norm(a);
  const normB = norm(b);
  if (normA === 0 || normB === 0) return 0;

  let dot = 0;
  for (const [token, count] of a) {
    const other = b.get(token);
    if (other) dot += count * other;
  }
  return dot / (normA * normB);
}

/**
 * @param {object[]} files 候选文件
 * @param {object|null} target 目标文件
 * @param {{limit?:number, contents?:Map<string,string>|Record<string,string>}} [options]
 *   contents 是「文件 id → 正文」，传了才会把正文算进相似度。
 * @returns {{file:object, score:number, sharedTokens:string[]}[]}
 */
export function findSimilar(files, target, options = {}) {
  const limit = Number(options.limit ?? 5);
  const list = Array.isArray(files) ? files : [];
  if (!target || !Array.isArray(list) || list.length === 0) return [];

  const contents = options.contents ?? null;
  const contentOf = (file) => {
    if (!contents || !file) return "";
    if (typeof contents.get === "function") return contents.get(file.id) ?? "";
    return contents[file.id] ?? "";
  };

  const targetTokens = tokensOf(target, contentOf(target));
  const targetRaw = toVector(targetTokens);
  if (targetRaw.size === 0) return [];

  // 全库文档频率：让「常见词」不再主导相似度
  const df = documentFrequency(list, contentOf);
  const total = Math.max(1, list.length);

  // 「pdf」「download」这类类型/位置词：降权参与排序，但不作为"共同点"展示
  const lowInfo = new Set();
  for (const file of list) {
    for (const token of tokenize(TYPE_LABEL[file?.type] ?? "")) lowInfo.add(token);
    for (const token of tokenize(file?.location ?? "")) lowInfo.add(token);
  }

  const targetVector = weightedVector(targetRaw, df, total, lowInfo);

  const scored = [];
  for (const file of list) {
    if (!file || file.id === target.id) continue;

    const raw = toVector(tokensOf(file, contentOf(file)));
    const vector = weightedVector(raw, df, total, lowInfo);
    const score = cosine(targetVector, vector);
    if (score <= 0) continue;

    // 共同词按 IDF 从高到低排：先展示"最有辨识度"的共同点
    const sharedTokens = [...targetRaw.keys()]
      .filter((token) => raw.has(token) && !lowInfo.has(token))
      .sort((a, b) => idfOf(df.get(b) ?? 1, total) - idfOf(df.get(a) ?? 1, total));

    scored.push({ file, score, sharedTokens, lowInfoOnly: sharedTokens.length === 0 });
  }

  return scored
    .sort((a, b) => b.score - a.score || a.file.name.localeCompare(b.file.name))
    .slice(0, Math.max(0, limit));
}
