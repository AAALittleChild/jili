/**
 * 正文抽取：把文件内容变成可检索的文本。
 *
 * 约束：
 *  - 零依赖（不用 pdf.js / mammoth）。OOXML（docx/pptx/xlsx）本质是 zip + XML，
 *    自己解析够用；PDF 需要专门库，本项目不支持，会明确返回 unsupported。
 *  - 解压算法由调用方注入（浏览器用 DecompressionStream，Node 测试用 zlib），
 *    这样同一份逻辑在两个环境里都能跑、也都能测。
 *  - 只做本地文本化，不产生任何网络请求。
 */

import { extractLegacyDocText } from "./legacyDoc.js";

const TEXT_EXTENSIONS = new Set([
  "txt", "md", "markdown", "csv", "tsv", "json", "xml", "html", "htm",
  "js", "mjs", "ts", "css", "py", "java", "c", "h", "yml", "yaml", "log", "ini", "conf",
]);

const OOXML_EXTENSIONS = new Set(["docx", "pptx", "xlsx"]);

export const MAX_CHARS = 20000;

function extensionOf(name) {
  const dot = String(name ?? "").lastIndexOf(".");
  return dot >= 0 ? String(name).slice(dot + 1).toLowerCase() : "";
}

/** UTF-8 解码，非法字节用替换符而不是抛错 */
export function decodeText(bytes) {
  try {
    return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  } catch {
    return "";
  }
}

/**
 * 读 zip 里的条目：只处理单卷、未加密、stored(0) / deflate(8)。
 * inflateRaw 允许是异步函数——浏览器的 DecompressionStream 只有异步接口。
 * @param {Uint8Array} bytes
 * @param {(data:Uint8Array)=>Uint8Array|Promise<Uint8Array>} inflateRaw
 * @returns {Promise<Map<string, Uint8Array>>}
 */
export async function readZipEntries(bytes, inflateRaw) {
  const entries = new Map();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // 从尾部找 End Of Central Directory（0x06054b50），最多回退 64KB
  let eocd = -1;
  const floor = Math.max(0, bytes.length - 66000);
  for (let i = bytes.length - 22; i >= floor; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return entries;

  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);

  for (let index = 0; index < count; index += 1) {
    if (view.getUint32(offset, true) !== 0x02014b50) break;

    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = decodeText(bytes.subarray(offset + 46, offset + 46 + nameLength));

    offset += 46 + nameLength + extraLength + commentLength;

    if (view.getUint32(localOffset, true) !== 0x04034b50) continue;
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const data = bytes.subarray(dataStart, dataStart + compressedSize);

    if (method === 0) {
      entries.set(name, data);
    } else if (method === 8 && typeof inflateRaw === "function") {
      try {
        entries.set(name, await inflateRaw(data));
      } catch {
        /* 单个条目解压失败不影响其他条目 */
      }
    }
  }

  return entries;
}

/** 把 XML/HTML 变成纯文本：去标签、解实体、压空白 */
export function stripMarkup(xml) {
  return String(xml ?? "")
    .replace(/<\?[\s\S]*?\?>/g, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/\s+/g, " ")
    .trim();
}

/** 从 OOXML 的条目里挑出正文所在的那几个 */
function pickOoxmlParts(entries, ext) {
  const names = [...entries.keys()];
  const pick = (re) => names.filter((name) => re.test(name)).sort();

  if (ext === "docx") return pick(/^word\/document\d*\.xml$/i);
  if (ext === "pptx") return pick(/^ppt\/slides\/slide\d+\.xml$/i);
  if (ext === "xlsx") return pick(/^xl\/sharedStrings\.xml$/i);
  return [];
}

/**
 * 从文件字节里抽正文（异步：OOXML 需要解压，浏览器解压只有异步接口）。
 * @param {Uint8Array} bytes
 * @param {string} name 文件名（用来判断类型）
 * @param {{inflateRaw?:(data:Uint8Array)=>Uint8Array|Promise<Uint8Array>, maxChars?:number}} [options]
 * @returns {Promise<{text:string, kind:string, truncated?:boolean, reason?:string}>}
 */
export async function extractTextFromBytes(bytes, name, options = {}) {
  const maxChars = Number(options.maxChars ?? MAX_CHARS);
  const ext = extensionOf(name);
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes ?? []);

  if (data.length === 0) {
    return { text: "", kind: "empty", reason: "文件是空的" };
  }

  let raw = "";
  let kind = "text";

  if (TEXT_EXTENSIONS.has(ext)) {
    raw = decodeText(data);
  } else if (OOXML_EXTENSIONS.has(ext)) {
    if (typeof options.inflateRaw !== "function") {
      return { text: "", kind: "unsupported", reason: "当前环境不支持解压 OOXML，需要提供 inflateRaw" };
    }
    const entries = await readZipEntries(data, options.inflateRaw);
    const parts = pickOoxmlParts(entries, ext);
    if (parts.length === 0) {
      return { text: "", kind: "unsupported", reason: "压缩包里没找到正文部件" };
    }
    // 幻灯片可能很多，限制前 40 个，避免超大文件拖慢
    raw = parts.slice(0, 40).map((part) => stripMarkup(decodeText(entries.get(part)))).join(" ");
    kind = "ooxml";
  } else if (ext === "doc" || ext === "xls") {
    // 旧版 Office：二进制格式，只能粗提取（会漏字，也可能有噪音）
    return extractLegacyDocText(data, { maxChars });
  } else if (ext === "pdf") {
    if (typeof options.pdfExtract === "function") {
      const result = await options.pdfExtract(data);
      return result;
    }
    return {
      text: "",
      kind: "unsupported",
      reason: "当前没有加载 PDF 解析器（点「抽正文」时会自动加载）",
    };
  } else {
    return { text: "", kind: "unsupported", reason: `暂不支持 .${ext || "未知"} 类型的正文抽取` };
  }

  const cleaned = String(raw).replace(/\u0000/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) return { text: "", kind: "empty", reason: "没有抽到可读文本" };

  const truncated = cleaned.length > maxChars;
  return { text: truncated ? cleaned.slice(0, maxChars) : cleaned, kind, truncated };
}
