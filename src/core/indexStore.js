/**
 * 词表索引的记录形状与失效判据（纯逻辑，不碰 IndexedDB）。
 *
 * 为什么单独抽一层：
 *  - 隐私承诺要求「只存词，不存原文」，那么"什么能进记录"就必须被代码锁住，
 *    不能靠调用方自觉；
 *  - 文件变了（大小/时间）就失效、索引版本变了就重建——这些判据要被测试直接断言，
 *    否则「重开 App 还能搜」很容易变成"搜到的其实是旧内容"。
 */

/** 索引格式版本：改了 token 切分或字段含义就加一，旧记录会整体失效 */
export const INDEX_VERSION = 1;

/** 每个文件最多落盘多少个词（策划书 7.2 定的上限） */
export const MAX_STORED_TOKENS = 200;

/**
 * 生成一条索引记录。**只接收 token，不接收原文**——这里刻意不留 content 字段，
 * 谁想把正文塞进来都塞不进去。
 * @param {object} file
 * @param {string[]} tokens 已分好的词
 * @param {{kind?:string, truncated?:boolean, now?:number}} [options]
 * @returns {object}
 */
export function toIndexRecord(file, tokens, options = {}) {
  const list = Array.isArray(tokens) ? tokens : [];
  return {
    id: String(file?.id ?? ""),
    name: String(file?.name ?? ""),
    sizeKB: Number(file?.sizeKB) ?? 0,
    modifiedAt: String(file?.modifiedAt ?? ""),
    kind: String(options.kind ?? "content"),
    tokens: [...new Set(list.map((token) => String(token)).filter(Boolean))].slice(0, MAX_STORED_TOKENS),
    truncated: Boolean(options.truncated),
    indexedAt: Number(options.now) || Date.now(),
    version: INDEX_VERSION,
  };
}

/**
 * 记录是否已经不能代表当前文件。
 * 判据只有三个：版本变了、大小变了、修改时间变了。
 * @param {object|null} record
 * @param {object} file
 * @returns {boolean}
 */
export function isRecordStale(record, file) {
  if (!record || !file) return true;
  if (Number(record.version) !== INDEX_VERSION) return true;
  if (String(record.id) !== String(file.id)) return true;
  if (Number(record.sizeKB) !== Number(file.sizeKB)) return true;
  if (String(record.modifiedAt) !== String(file.modifiedAt)) return true;
  return false;
}

/**
 * 记录数组 → 检索用的「id → 词表」容器。
 * 失效记录直接丢掉：宁可这次搜不到，也不要拿旧内容的词骗人。
 * @param {object[]} records
 * @param {object[]} files 当前文件集，用来判断失效
 * @returns {{tokens:Map<string,string[]>, counts:{total:number, fresh:number, stale:number, orphan:number}}}
 */
export function recordsToTokenMap(records, files) {
  const byId = new Map((Array.isArray(files) ? files : []).map((file) => [String(file.id), file]));
  const tokens = new Map();
  let stale = 0;
  let orphan = 0;
  let fresh = 0;

  for (const record of Array.isArray(records) ? records : []) {
    const file = byId.get(String(record?.id));
    if (!file) {
      orphan += 1;
      continue;
    }
    if (isRecordStale(record, file)) {
      stale += 1;
      continue;
    }
    tokens.set(String(record.id), Array.isArray(record.tokens) ? record.tokens : []);
    fresh += 1;
  }

  return { tokens, counts: { total: tokens.size, fresh, stale, orphan } };
}
