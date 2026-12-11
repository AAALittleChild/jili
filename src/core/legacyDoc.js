/**
 * 旧版 Office（.doc / .xls）的**粗提取**。
 *
 * 这些是二进制 OLE 格式，没有轻量解析器可用。这里只做"能搜到就赚"的提取：
 *  - 优先按 UTF-16LE 扫描中文/英文连续片段（Word 97+ 的正文多为 UTF-16）
 *  - 退化时按 GBK 扫描（更老的文档）
 *
 * **它一定会漏字、也一定会有噪音**，所以调用方要如实标注「粗提取」，
 * 不能当成和 docx 一样的正文。
 */

const CJK = /[\u4e00-\u9fff\u3400-\u4dbf]/;
const ASCII_WORD = /[A-Za-z0-9_@.:/\\-]/;
const PUNCT = /[，。、；：！？（）《》“”‘’·—…,.;:!?()[\]"'%+&=]/;

function isReadable(char) {
  // 空格算可读：英文句子靠它连成一段，否则会被切碎成单词
  return char === " " || CJK.test(char) || ASCII_WORD.test(char) || PUNCT.test(char);
}

/** 从字节里按 UTF-16LE 找连续可读片段 */
function utf16Runs(bytes, minRun) {
  const runs = [];
  let current = "";
  let index = 0;

  while (index + 1 < bytes.length) {
    const unit = bytes[index] | (bytes[index + 1] << 8);
    const char = String.fromCharCode(unit);

    if (unit !== 0 && isReadable(char)) {
      current += char;
    } else {
      if (current.length >= minRun) runs.push(current);
      current = "";
    }
    index += 2;
  }
  if (current.length >= minRun) runs.push(current);
  return runs;
}

/** 从字节里按 GBK 解码后找连续中文片段（TextDecoder 不支持 gbk 时返回空） */
function gbkRuns(bytes, minRun) {
  let decoded;
  try {
    decoded = new TextDecoder("gbk", { fatal: false }).decode(bytes);
  } catch {
    return [];
  }

  const runs = [];
  let current = "";
  for (const char of decoded) {
    if (CJK.test(char) || ASCII_WORD.test(char) || PUNCT.test(char)) {
      current += char;
    } else {
      if (current.length >= minRun) runs.push(current);
      current = "";
    }
  }
  if (current.length >= minRun) runs.push(current);
  return runs;
}

/**
 * 这段片段像不像"真的文字"？
 *
 * 随机二进制很容易碰巧拼出 `Mr椉` 这种假中文，所以要求：
 *  - 中文：至少 3 个汉字，且汉字占比 ≥ 50%
 *  - 英文：至少 8 个连续的可读字符
 */
function isPlausible(run) {
  if (run.length < 6) return false;

  const chars = [...run];
  const cjk = chars.filter((char) => CJK.test(char)).length;
  if (cjk >= 3 && cjk / chars.length >= 0.5) return true;

  const ascii = chars.filter((char) => ASCII_WORD.test(char)).length;
  return ascii >= 8 && ascii / chars.length >= 0.7;
}

/** 把片段拼起来并去重（同一个字符串在文件里常出现多次） */
function joinRuns(runs, maxChars) {
  const seen = new Set();
  const parts = [];

  for (const run of runs) {
    const text = run.replace(/\s+/g, " ").trim();
    if (text.length < 4) continue;
    if (!isPlausible(text)) continue;
    if (seen.has(text)) continue;
    seen.add(text);
    parts.push(text);
    if (parts.join(" ").length >= maxChars) break;
  }

  return parts.join(" ").slice(0, maxChars);
}

/**
 * @param {Uint8Array} bytes
 * @param {{maxChars?:number}} [options]
 * @returns {{text:string, kind:"doc"|"empty", reason?:string}}
 */
export function extractLegacyDocText(bytes, options = {}) {
  const maxChars = Math.max(100, Number(options.maxChars ?? 20000));
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes ?? []);

  if (data.length === 0) return { text: "", kind: "empty", reason: "文件是空的" };

  const utf16 = joinRuns(utf16Runs(data, 4), maxChars);
  if (utf16.length >= 6) return { text: utf16, kind: "doc" };

  const gbk = joinRuns(gbkRuns(data, 4), maxChars);
  if (gbk.length >= 6) return { text: gbk, kind: "doc" };

  return {
    text: "",
    kind: "empty",
    reason: "旧版 Office 文件里没扫到可读文字（建议另存为 .docx）",
  };
}
