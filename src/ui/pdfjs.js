/**
 * 浏览器端的 PDF 加载器：只在真的需要时才下载解析器。
 *
 * 数据边界：pdf.js 是**代码**，从自己的站点加载；
 * 用户的 PDF 字节只在内存里传给解析器，不产生网络请求。
 */
import { extractPdfText } from "../core/pdfText.js";

let loading = null;

/** 懒加载 pdf.js（约 1.8MB，只在第一次抽 PDF 正文时下载） */
export function loadPdfJs() {
  if (!loading) {
    loading = import("../../vendor/pdfjs/pdf.js").then((mod) => {
      // 始终显式指定 worker 路径：
      //  - 浏览器里以 module worker 加载这个同源文件
      //  - Node（测试）没有 Worker，pdf.js 会用这个路径做"假 worker"
      // 不指定的话它会自己拼出 pdf.worker.mjs，而我们的文件叫 .js
      if (mod.GlobalWorkerOptions) {
        mod.GlobalWorkerOptions.workerSrc = new URL("../../vendor/pdfjs/pdf.worker.js", import.meta.url).href;
      }
      return mod;
    });
  }
  return loading;
}

/**
 * 抽 PDF 正文。加载失败时返回 unsupported（不抛错，免得整批抽取中断）。
 * @param {Uint8Array} bytes
 * @returns {Promise<object>}
 */
export async function extractPdfFromBrowser(bytes) {
  try {
    const mod = await loadPdfJs();
    return await extractPdfText(bytes, { getDocument: mod.getDocument });
  } catch (error) {
    return {
      text: "",
      kind: "unsupported",
      reason: `PDF 解析器加载失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }
}
