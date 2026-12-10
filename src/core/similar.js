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

/** 把文件展开成词频向量：文件名、位置、类型、语义标签都算 */
function tokensOf(file) {
  if (file && typeof file === "object") {
    const cached = tokenCache.get(file);
    if (cached) return cached;
  }

  const meta = classify(file?.name ?? "", file?.path ?? "");
  const tokens = [
    ...tokenize(file?.name ?? ""),
    ...tokenize(file?.location ?? ""),
    ...tokenize(TYPE_LABEL[file?.type] ?? ""),
    ...meta.tags.flatMap((tag) => tokenize(tag)),
  ];

  if (file && typeof file === "object") tokenCache.set(file, tokens);
  return tokens;
}

function toVector(tokens) {
  const vector = new Map();
  for (const token of tokens) vector.set(token, (vector.get(token) ?? 0) + 1);
  return vector;
}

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
 * @param {{limit?:number}} [options]
 * @returns {{file:object, score:number, sharedTokens:string[]}[]}
 */
export function findSimilar(files, target, options = {}) {
  const limit = Number(options.limit ?? 5);
  const list = Array.isArray(files) ? files : [];
  if (!target || !Array.isArray(list) || list.length === 0) return [];

  const targetVector = toVector(tokensOf(target));
  if (targetVector.size === 0) return [];

  const scored = [];
  for (const file of list) {
    if (!file || file.id === target.id) continue;

    const vector = toVector(tokensOf(file));
    const score = cosine(targetVector, vector);
    if (score <= 0) continue;

    const sharedTokens = [...targetVector.keys()].filter((token) => vector.has(token));
    scored.push({ file, score, sharedTokens });
  }

  return scored
    .sort((a, b) => b.score - a.score || a.file.name.localeCompare(b.file.name))
    .slice(0, Math.max(0, limit));
}
