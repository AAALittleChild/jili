/**
 * BM25 打分（k1=1.2, b=0.75）。
 * 相比 TF-IDF，BM25 对「长文件名天然得分高」有抑制项，更公平。
 */

const K1 = 1.2;
const B = 0.75;

/**
 * 把一篇文档的词序列压成 {tf, len}。
 * 单独导出是为了让调用方把这一步的结果缓存起来——分词比统计 df 贵得多。
 * @param {string} id
 * @param {string[]} tokens
 * @returns {{id:string, tf:Map<string,number>, len:number}}
 */
export function prepareDoc(id, tokens) {
  const tf = new Map();
  for (const token of tokens) tf.set(token, (tf.get(token) ?? 0) + 1);
  return { id, tf, len: tokens.length };
}

/**
 * 由已准备好的文档组装索引（只算 df / avgdl）。
 * 文档集不变时可整份缓存；只变过滤条件时只需对子集重算这一步。
 * @param {{id:string, tf:Map<string,number>, len:number}[]} readyDocs
 * @returns {{docs:object[], df:Map<string,number>, avgdl:number, total:number}}
 */
export function indexFromPrepared(readyDocs) {
  const df = new Map();
  let totalLen = 0;

  for (const doc of readyDocs) {
    for (const token of doc.tf.keys()) df.set(token, (df.get(token) ?? 0) + 1);
    totalLen += doc.len;
  }

  return {
    docs: readyDocs,
    df,
    avgdl: readyDocs.length > 0 ? totalLen / readyDocs.length : 0,
    total: readyDocs.length,
  };
}

/**
 * @param {{id:string, tokens:string[]}[]} docs
 * @returns {{docs:{id:string,tf:Map<string,number>,len:number}[], df:Map<string,number>, avgdl:number, total:number}}
 */
export function buildIndex(docs) {
  return indexFromPrepared(docs.map((doc) => prepareDoc(doc.id, doc.tokens)));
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
