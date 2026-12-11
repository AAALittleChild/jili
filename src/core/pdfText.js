/**
 * PDF 正文抽取。
 *
 * 解析器由调用方注入（浏览器里是自托管的 pdf.js），这样：
 *  - 内核保持可测试（Node 里可以塞一个假解析器，也可以塞真的 pdf.js）
 *  - 没有解析器时如实返回 unsupported，而不是假装成功
 *
 * 数据边界：只在本机把已有的字节解析成文本，不产生任何网络请求。
 */

/** 默认最多看 40 页：再多的页对"找文件"帮助有限，但很费时间 */
export const MAX_PDF_PAGES = 40;
export const MAX_PDF_CHARS = 20000;

/**
 * @param {Uint8Array} bytes
 * @param {{getDocument?:Function, maxPages?:number, maxChars?:number}} [options]
 * @returns {Promise<{text:string, kind:string, pages?:number, truncated?:boolean, reason?:string}>}
 */
export async function extractPdfText(bytes, options = {}) {
  const getDocument = options.getDocument;
  if (typeof getDocument !== "function") {
    return { text: "", kind: "unsupported", reason: "缺少 PDF 解析器" };
  }

  const maxPages = Math.max(1, Number(options.maxPages ?? MAX_PDF_PAGES));
  const maxChars = Math.max(1, Number(options.maxChars ?? MAX_PDF_CHARS));

  let doc;
  try {
    doc = await getDocument({ data: bytes, isEvalSupported: false, useSystemFonts: true }).promise;
  } catch (error) {
    return {
      text: "",
      kind: "unsupported",
      reason: `PDF 解析失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }

  const total = Number(doc?.numPages ?? 0);
  const pages = Math.min(total, maxPages);
  const parts = [];
  let collected = 0;

  for (let index = 1; index <= pages; index += 1) {
    try {
      const page = await doc.getPage(index);
      const content = await page.getTextContent();
      const line = (content?.items ?? [])
        .map((item) => item?.str ?? "")
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();

      if (line) {
        parts.push(line);
        collected += line.length;
      }
      page.cleanup?.();
    } catch {
      /* 单页失败不影响其他页 */
    }
    if (collected >= maxChars) break;
  }

  try {
    await doc.destroy?.();
  } catch {
    /* 销毁失败无所谓 */
  }

  const text = parts.join(" ").slice(0, maxChars);
  if (!text) {
    return { text: "", kind: "empty", reason: "PDF 里没有可提取的文字（可能是扫描件）" };
  }

  return { text, kind: "pdf", pages, truncated: collected > maxChars };
}
