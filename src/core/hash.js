/**
 * 分块哈希：不把整个文件读进内存，适合大文件查重。
 *
 * 做法：每块单独摘要，再把「总长度 + 块大小 + 各块摘要」一起摘要。
 * 这样内存只跟块大小有关，且同内容必然同哈希、不同内容几乎不可能相同。
 *
 * 摘要算法由调用方注入（浏览器 crypto.subtle / Node crypto），便于测试。
 */

/** 默认块大小：4MB */
export const DEFAULT_CHUNK = 4 * 1024 * 1024;

/** 单文件上限（分块后内存不再是大问题，但仍要防极端） */
export const MAX_HASH_BYTES = 2 * 1024 * 1024 * 1024;

function toHex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function concat(chunks) {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/**
 * @param {{size:number, slice:(start:number,end:number)=>{arrayBuffer:()=>Promise<ArrayBuffer>}}} file
 * @param {{digest:(data:Uint8Array)=>Promise<Uint8Array>, chunkSize?:number}} options
 * @returns {Promise<string>} 十六进制摘要
 */
export async function hashFileStream(file, options = {}) {
  const digest = options.digest;
  if (typeof digest !== "function") throw new Error("缺少摘要函数");

  const total = Number(file?.size ?? 0);
  if (!Number.isFinite(total) || total < 0) throw new Error("文件大小不合法");
  if (total > MAX_HASH_BYTES) throw new Error("文件过大，已跳过");

  const chunkSize = Math.max(1, Number(options.chunkSize ?? DEFAULT_CHUNK));
  const parts = [];

  if (total === 0) {
    parts.push(new Uint8Array(await digest(new Uint8Array(0))));
  } else {
    for (let start = 0; start < total; start += chunkSize) {
      const end = Math.min(start + chunkSize, total);
      const buffer = await file.slice(start, end).arrayBuffer();
      parts.push(new Uint8Array(await digest(new Uint8Array(buffer))));
    }
  }

  const header = new TextEncoder().encode(`${total}:${chunkSize}:`);
  const combined = concat([header, ...parts]);
  return toHex(new Uint8Array(await digest(combined)));
}
