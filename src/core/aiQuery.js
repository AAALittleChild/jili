/**
 * A 层：让大模型把自然语言「翻译」成结构化查询条件。
 *
 * 三条硬规则（写死在代码里，不靠自觉）：
 *  1. **只发送用户输入的查询文本**，不发送任何文件信息、不含正文
 *  2. 模型返回的内容必须经过白名单校验，只认已知字段与合法取值
 *  3. 模型只做「解析」，不参与召回与排序——结果的排序仍由本地引擎决定
 */

export const AI_FIELDS = ["year", "month", "type", "category", "minSizeKB", "maxSizeKB", "keywords"];

export const AI_TYPES = ["image", "video", "audio", "pdf", "doc", "archive", "apk", "code", "other"];

export const AI_CATEGORIES = ["财务", "身份", "法律", "生物识别", "备份"];

/**
 * 构造提示词。只把查询文本放进去——这是数据边界的唯一入口。
 * @param {string} query
 * @returns {string}
 */
export function buildQueryPrompt(query) {
  return `你是文件检索的查询解析器。把用户的中文查询解析成 JSON，不要输出任何解释。

字段（全部可选，没有就省略）：
- year: 四位年份数字
- month: 1-12
- type: ${AI_TYPES.join(" | ")}
- category: ${AI_CATEGORIES.join(" | ")}
- minSizeKB: 数字，单位 KB
- maxSizeKB: 数字，单位 KB
- keywords: 字符串数组，用于文件名匹配的关键词（不要包含月份、年份、"大于10MB"这类已由上面字段表达的部分）

只输出 JSON，例如：
{"year":2025,"type":"pdf","keywords":["发票"]}

用户查询：${String(query ?? "").slice(0, 200)}`;
}

/** 去掉 ```json 包裹 */
function stripFence(text) {
  return String(text ?? "")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
}

/**
 * 校验并取出合法约束。非法字段一律丢弃，绝不"猜一个"。
 * @param {string} text 模型原始输出
 * @returns {{parsed:object|null, error:string|null}}
 */
export function parseAiResponse(text) {
  const raw = stripFence(text);
  if (!raw) return { parsed: null, error: "模型没有返回内容" };

  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return { parsed: null, error: "模型返回的不是合法 JSON" };
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { parsed: null, error: "模型返回的结构不对" };
  }

  const parsed = {};

  if (Number.isInteger(data.year) && data.year >= 1970 && data.year <= 2100) {
    parsed.year = data.year;
  }
  if (Number.isInteger(data.month) && data.month >= 1 && data.month <= 12) {
    parsed.month = data.month;
  }
  if (AI_TYPES.includes(data.type)) parsed.type = data.type;
  if (AI_CATEGORIES.includes(data.category)) parsed.category = data.category;
  if (Number.isFinite(data.minSizeKB) && data.minSizeKB > 0) parsed.minSizeKB = Math.round(data.minSizeKB);
  if (Number.isFinite(data.maxSizeKB) && data.maxSizeKB > 0) parsed.maxSizeKB = Math.round(data.maxSizeKB);

  if (Array.isArray(data.keywords)) {
    const keywords = data.keywords
      .filter((word) => typeof word === "string")
      .map((word) => word.trim())
      .filter(Boolean)
      .slice(0, 8);
    if (keywords.length > 0) parsed.keywords = keywords;
  }

  if (Object.keys(parsed).length === 0) {
    return { parsed: null, error: "模型没有给出可用的约束" };
  }
  return { parsed, error: null };
}

/**
 * 合并本地解析与模型解析：模型给的字段覆盖本地，但本地已识别的关键词保留并合并。
 * @param {object} base parseQuery() 的结果
 * @param {object|null} extra 模型解析结果
 * @returns {object}
 */
export function mergeParsed(base, extra) {
  if (!extra || typeof extra !== "object") return base;

  const merged = { ...base };
  for (const key of ["year", "month", "type", "category", "minSizeKB", "maxSizeKB"]) {
    if (extra[key] !== undefined) merged[key] = extra[key];
  }

  const baseKeywords = Array.isArray(base.keywords) ? base.keywords : [];
  const extraKeywords = Array.isArray(extra.keywords) ? extra.keywords : [];
  if (extraKeywords.length > 0) {
    merged.keywords = [...new Set([...baseKeywords, ...extraKeywords])];
  }

  return merged;
}

/**
 * 把模型解析结果写成一句可展示的说明，让用户看得见「它理解成了什么」。
 * @param {object|null} extra
 * @returns {string}
 */
export function describeAiParsed(extra) {
  if (!extra) return "";
  const bits = [];
  if (extra.year) bits.push(`${extra.year} 年`);
  if (extra.month) bits.push(`${extra.month} 月`);
  if (extra.type) bits.push(`类型 ${extra.type}`);
  if (extra.category) bits.push(`类别 ${extra.category}`);
  if (extra.minSizeKB) bits.push(`>${extra.minSizeKB}KB`);
  if (extra.maxSizeKB) bits.push(`<${extra.maxSizeKB}KB`);
  if (Array.isArray(extra.keywords) && extra.keywords.length > 0) {
    bits.push(`关键词 ${extra.keywords.join(" ")}`);
  }
  return bits.join(" · ");
}
