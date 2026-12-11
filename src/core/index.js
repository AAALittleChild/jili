/**
 * 内核桶文件（barrel）—— 测试、UI、未来的 Android 适配层都只从这里导入。
 * 实现分散在 text / rules / bm25 / search 四个模块里。
 */
export { normalize, tokenize, expand, parseQuery, suggestCorrection, classifyIntent, INTENT_LABELS } from "./text.js";
export { classify, mapType, TYPE_LABEL, LEVEL_WEIGHT, parseRules, setCustomRules, getCustomRules } from "./rules.js";
export { locationLabel, isMapped } from "./place.js";
export { buildAdvice } from "./advice.js";
export {
  applyFilters,
  sortEntries,
  describeFilters,
  emptyFilters,
  hasFilters,
  filesToCsv,
  countByLocation,
  toCsv,
  SORT_LABELS,
  LEVEL_ORDER,
} from "./listView.js";
export { EVAL_SET_ID, evalCases } from "./evalset.js";
export { buildIndex, bm25Score } from "./bm25.js";
export { search, WEIGHTS, buildLexicon } from "./search.js";
export { buildTimeline } from "./timeline.js";
export { findDuplicates } from "./duplicates.js";
export { findSimilar } from "./similar.js";
export { rankOf, recallAtK, meanReciprocalRank } from "./metrics.js";
export { extractTextFromBytes, stripMarkup, readZipEntries } from "./textExtract.js";
export { buildQueryPrompt, parseAiResponse, mergeParsed, describeAiParsed, AI_FIELDS, AI_TYPES, AI_CATEGORIES } from "./aiQuery.js";
export { PROVIDERS, filterProviders, getProvider } from "./providers.js";
export { planBatches } from "./batch.js";
export { hashFileStream, DEFAULT_CHUNK, MAX_HASH_BYTES } from "./hash.js";
export { detectInAppBrowser } from "./env.js";
export { addHistory, normalizeHistory, HISTORY_LIMIT } from "./history.js";
