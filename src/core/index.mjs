/**
 * 内核桶文件（barrel）—— 测试、UI、未来的 Android 适配层都只从这里导入。
 * 实现分散在 text / rules / bm25 / search 四个模块里。
 */
export { normalize, tokenize, expand, parseQuery } from "./text.mjs";
export { classify, mapType, TYPE_LABEL, LEVEL_WEIGHT } from "./rules.mjs";
export { buildIndex, bm25Score } from "./bm25.mjs";
export { search, WEIGHTS } from "./search.mjs";
