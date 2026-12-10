/**
 * 持久化层：把「一次扫描」存成可复用的快照，并算出增量差异。
 *
 * 纯逻辑（diffScans / toSnapshot / fromSnapshot / fileSignature）在 Node 里被测试；
 * IndexedDB 读写包在 loadSnapshot / saveSnapshot 里，环境不可用时静默降级——
 * 存不下最多是「下次还得重扫」，不该让页面炸掉。
 */

export const SNAPSHOT_VERSION = 1;

const DB_NAME = "jiili";
const STORE = "snapshot";
const KEY = "last";

/** 一个文件的「内容指纹」：路径 + 大小 + 修改时间 */
export function fileSignature(file) {
  return [file?.path ?? "", file?.sizeKB ?? 0, file?.modifiedAt ?? ""].join("|");
}

/**
 * 对比两次扫描，得出增量。
 * @param {object[]} prev 上次的文件清单
 * @param {object[]} next 本次的文件清单
 * @returns {{added:number, changed:number, removed:number, unchanged:number}}
 */
export function diffScans(prev, next) {
  const prevList = Array.isArray(prev) ? prev : [];
  const nextList = Array.isArray(next) ? next : [];

  const prevSignatures = new Map(prevList.map((file) => [file.path, fileSignature(file)]));
  let added = 0;
  let changed = 0;
  let unchanged = 0;

  for (const file of nextList) {
    if (!prevSignatures.has(file.path)) added += 1;
    else if (prevSignatures.get(file.path) === fileSignature(file)) unchanged += 1;
    else changed += 1;
  }

  const nextPaths = new Set(nextList.map((file) => file.path));
  const removed = prevList.filter((file) => !nextPaths.has(file.path)).length;

  return { added, changed, removed, unchanged };
}

/**
 * 生成可存储的快照。
 * @param {object[]} files
 * @param {{source?:string, scannedAt?:number}} [meta]
 */
export function toSnapshot(files, meta = {}) {
  const list = Array.isArray(files) ? files : [];
  return {
    version: SNAPSHOT_VERSION,
    source: typeof meta.source === "string" ? meta.source : "",
    scannedAt: Number(meta.scannedAt) || Date.now(),
    files: list.map((file) => ({ ...file })),
  };
}

/**
 * 读回快照；版本不符或数据损坏一律返回 null（宁可重扫，也不要用错误数据）。
 * @param {unknown} raw
 * @returns {{source:string, scannedAt:number, files:object[]}|null}
 */
export function fromSnapshot(raw) {
  if (!raw || typeof raw !== "object") return null;
  if (raw.version !== SNAPSHOT_VERSION) return null;
  if (!Array.isArray(raw.files)) return null;
  return {
    source: typeof raw.source === "string" ? raw.source : "",
    scannedAt: Number(raw.scannedAt) || 0,
    files: raw.files,
  };
}

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function withStore(db, mode) {
  return db.transaction(STORE, mode).objectStore(STORE);
}

/**
 * 从 IndexedDB 读上次的扫描结果；任何异常都当成「没有缓存」。
 * @returns {Promise<{source:string, scannedAt:number, files:object[]}|null>}
 */
export async function loadSnapshot() {
  if (typeof indexedDB === "undefined") return null;
  try {
    const db = await openDb();
    const value = await new Promise((resolve, reject) => {
      const request = withStore(db, "readonly").get(KEY);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return fromSnapshot(value);
  } catch {
    return null;
  }
}

/**
 * 保存本次扫描结果。存不下也不抛错——最多下次重扫。
 * @param {{version:number, source:string, scannedAt:number, files:object[]}} snapshot
 * @returns {Promise<boolean>}
 */
export async function saveSnapshot(snapshot) {
  if (typeof indexedDB === "undefined") return false;
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const request = withStore(db, "readwrite").put(snapshot, KEY);
      request.onsuccess = () => resolve(true);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return true;
  } catch {
    return false;
  }
}
