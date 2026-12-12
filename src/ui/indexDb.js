/**
 * 词表索引的落盘层（IndexedDB）：只写 `jilii-index`，与扫描快照分开。
 *
 * 三条边界：
 *  - 只有词、文件 id 与时间戳，没有正文、没有缩略图、没有文件字节；
 *  - 任何异常都返回"没做成"，绝不把失败包装成成功（调用方据此提示用户）；
 *  - 清空是物理清空，清完再读必须是空——这样隐私承诺才可被外部验证。
 */
import { INDEX_VERSION, toIndexRecord } from "../core/indexStore.js";

export const INDEX_DB_NAME = "jiili-index";
export const INDEX_STORE = "entries";

function openIndexDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(INDEX_DB_NAME, INDEX_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(INDEX_STORE)) db.createObjectStore(INDEX_STORE, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function done(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** 批量写：一条事务写完，避免几百条各开一次事务 */
export async function saveIndexRecords(records) {
  if (typeof indexedDB === "undefined") return false;
  const list = Array.isArray(records) ? records : [];
  if (list.length === 0) return true;
  try {
    const db = await openIndexDb();
    const tx = db.transaction(INDEX_STORE, "readwrite");
    const store = tx.objectStore(INDEX_STORE);
    for (const record of list) store.put(record);
    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch {
    return false;
  }
}

/** 读全部记录；读不到就返回空数组（当作尚未建索引） */
export async function loadIndexRecords() {
  if (typeof indexedDB === "undefined") return [];
  try {
    const db = await openIndexDb();
    const store = db.transaction(INDEX_STORE, "readonly").objectStore(INDEX_STORE);
    const all = await done(store.getAll());
    db.close();
    return Array.isArray(all) ? all : [];
  } catch {
    return [];
  }
}

/** 清空索引：先 clear 再 close，返回是否真的清成功 */
export async function clearIndexRecords() {
  if (typeof indexedDB === "undefined") return false;
  try {
    const db = await openIndexDb();
    const tx = db.transaction(INDEX_STORE, "readwrite");
    tx.objectStore(INDEX_STORE).clear();
    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch {
    return false;
  }
}

/**
 * 把一批文件 + 词表写进索引。
 * @param {object[]} files
 * @param {Map<string,string[]>|Record<string,string[]>} tokensById
 * @param {{now?:number}} [options]
 * @returns {Promise<{ok:boolean, written:number}>}
 */
export async function writeTokensForFiles(files, tokensById, options = {}) {
  const getTokens = (id) =>
    typeof tokensById?.get === "function" ? tokensById.get(id) : tokensById?.[id];
  const records = [];
  for (const file of Array.isArray(files) ? files : []) {
    const tokens = getTokens(file.id);
    if (!Array.isArray(tokens) || tokens.length === 0) continue;
    records.push(toIndexRecord(file, tokens, { kind: "content", now: options.now }));
  }
  const ok = await saveIndexRecords(records);
  return { ok, written: ok ? records.length : 0 };
}
