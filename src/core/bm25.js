/**
 * BM25 打分（k1=1.2, b=0.75）。
 * 相比 TF-IDF，BM25 对「长文件名天然得分高」有抑制项，更公平。
 */

const K1 = 1.2;
const B = 0.75;

/**
 * @param {{id:string, tokens:string[]}[]} docs
 * @returns {{docs:{id:string,tf:Map<string,number>,len:number}[], df:Map<string,number>, avgdl:number, total:number}}
 */
export function buildIndex(docs) {
  const df = new Map();
  const prepared = [];
  let totalLen = 0;

  for (const doc of docs) {
    const tf = new Map();
    for (const token of doc.tokens) tf.set(token, (tf.get(token) ?? 0) + 1);
    for (const token of tf.keys()) df.set(token, (df.get(token) ?? 0) + 1);
    totalLen += doc.tokens.length;
    prepared.push({ id: doc.id, tf, len: doc.tokens.length });
  }

  return {
    docs: prepared,
    df,
    avgdl: prepared.length > 0 ? totalLen / prepared.length : 0,
    total: prepared.length,
  };
}

/**
 * @param {ReturnType<typeof buildIndex>} index
 * @param {string[]} terms
 * @returns {Map<string, number>} docId → 分数（未命中的文档不在 Map 里）
 */
export function bm25Score(index, terms) {
  const scores = new Map();
  if (index.total === 0) return scores;

  const unique = [...new Set(terms)];
  for (const doc of index.docs) {
    let score = 0;
    for (const term of unique) {
      const freq = doc.tf.get(term) ?? 0;
      if (freq === 0) continue;
      const df = index.df.get(term) ?? 0;
      const idf = Math.log(1 + (index.total - df + 0.5) / (df + 0.5));
      const norm = K1 * (1 - B + (B * doc.len) / (index.avgdl || 1));
      score += idf * ((freq * (K1 + 1)) / (freq + norm));
    }
    if (score > 0) scores.set(doc.id, score);
  }
  return scores;
}
