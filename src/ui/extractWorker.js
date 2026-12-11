/**
 * 正文抽取 Worker：把 txt / docx / pptx / xlsx / 旧版 doc 的解析挪出主线程。
 *
 * 边界：
 *  - PDF 不走这里。pdf.js 需要 DOM 环境，必须在主线程加载；
 *    主线程按扩展名判断，pdf 直接自己处理。
 *  - 任何异常都把错误抛回主线程，由主线程回退到「自己解析」，
 *    不让一个 Worker 故障变成「抽不出正文」。
 */
import { extractTextFromBytes } from "../core/textExtract.js";

/** 与主线程同款的浏览器端 deflate 解压 */
async function inflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function handleMessage(event) {
  const { id, name, bytes } = event.data ?? {};
  try {
    const result = await extractTextFromBytes(new Uint8Array(bytes), name, { inflateRaw });
    self.postMessage({ id, result });
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  }
}

/**
 * 只在真的跑在 Worker 里时注册。
 * Node 里（模块可加载性检查、lint）没有 `self`，直接 import 不该炸。
 */
if (typeof self !== "undefined" && typeof self.addEventListener === "function") {
  self.addEventListener("message", handleMessage);
}
