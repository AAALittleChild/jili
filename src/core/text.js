/**
 * 文本层：归一化、分词、同义扩展、查询解析。
 * 全部纯函数、零依赖，可被 Node 测试与浏览器 UI 共用。
 */

/** 常见繁体 → 简体（只覆盖文件命名里高频出现的字，不做通用转换） */
const TW2CN = {
  發: "发", 票: "票", 證: "证", 護: "护", 銀: "银", 帳: "账", 賬: "账",
  約: "约", 憑: "凭", 據: "据", 圖: "图", 錄: "录", 專: "专", 案: "案",
  電: "电", 話: "话", 網: "网", 檔: "档", 資: "资", 產: "产", 學: "学",
  醫: "医", 療: "疗", 個: "个", 人: "人", 報: "报", 銷: "销", 費: "费",
  稅: "税", 單: "单", 對: "对", 戶: "户", 碼: "码", 點: "点",
  紋: "纹", 簽: "签", 駕: "驾", 駛: "驶",
};

const STOP = new Set([
  "的", "了", "在", "是", "我", "有", "和", "就", "不", "都", "把", "被",
  "这", "那", "个", "些", "什么", "吗", "吧", "呢", "啊", "与", "及", "或",
  "the", "a", "an", "is", "are", "was", "were", "in", "on", "at", "to", "of",
  "and", "or", "for", "with", "by", "from", "as", "it", "this", "that",
]);

/** 文件域词典（正向最大匹配用；条目越贴近文件名越有效） */
const DICT = new Set([
  "身份证", "身份", "证件", "护照", "签证", "驾驶证", "行驶证", "银行卡", "银行", "信用卡",
  "工资", "流水", "账单", "发票", "报销", "存款", "理财", "股票", "基金",
  "酒店", "住宿", "住宿费", "餐饮", "交通", "话费", "水电", "物业", "装修", "押金",
  "出差", "行程", "金额", "合计", "单价", "数量", "订单", "报价", "客户",
  "合同", "协议", "保密", "证书", "营业执照", "判决", "诉讼", "简历",
  "通讯录", "备份", "导出", "聊天记录", "微信", "截图", "验证码",
  "指纹", "人脸", "虹膜", "声纹", "密码", "私钥", "凭证", "社保", "保险",
  "病历", "体检", "录音", "会议", "纪要", "周报", "报告", "项目", "公司",
  "去年的", "去年", "今年", "前年", "上月", "本月", "最近",
  "照片", "图片", "相册", "视频", "音频", "文档", "压缩包", "安装包", "代码",
  "大于", "小于", "超过", "低于", "所有", "全部", "哪些", "找出", "查找", "搜索",
  "敏感", "机密", "风险", "安全", "加密", "保护", "未加密", "已加密",
  "最大", "最小", "占用", "分布", "统计", "分析", "情况", "里面", "文件夹",
]);

const ASCII = /[a-z0-9]+/g;
const HAN = /[\u4e00-\u9fa5]+/g;

/**
 * 归一化：NFKC（全角→半角）→ 小写 → 繁体归简 → 压缩空白。
 * @param {string} input
 * @returns {string}
 */
export function normalize(input) {
  if (typeof input !== "string") return "";
  const half = input.normalize("NFKC").toLowerCase();
  let out = "";
  for (const ch of half) out += TW2CN[ch] ?? ch;
  return out.replace(/\s+/g, " ").trim();
}

/**
 * 中文正向最大匹配 + 英文数字切分。
 * 中文单字不入索引（噪声过大），英文/数字长度 ≥2 才保留。
 * @param {string} input
 * @returns {string[]}
 */
/**
 * 对一个连续汉字串做正向最大匹配，同时回报「被词典覆盖了多少字」。
 * 覆盖度用来判断一句话是不是已经是合法查询（合法就不该被"纠错"）。
 * @param {string} run
 * @returns {{tokens:string[], covered:number}}
 */
function segmentHan(run) {
  const tokens = [];
  let covered = 0;
  let i = 0;

  while (i < run.length) {
    let matched = false;
    const maxLen = Math.min(6, run.length - i);
    for (let len = maxLen; len >= 2; len -= 1) {
      const word = run.slice(i, i + len);
      if (DICT.has(word)) {
        if (!STOP.has(word)) tokens.push(word);
        i += len;
        covered += len;
        matched = true;
        break;
      }
    }
    if (!matched) {
      // 词典没收录的词（软件 / 工具 / 计算机 / 武汉…）不能整词丢掉。
      // 之前这里直接 i+=1，导致这些查询变成空查询 → 零命中，是实打实的故障。
      //
      // 但不能无脑双字滑窗：例如「找工作用的简历」会被切成「找工/作用/的简」，
      // 反而把真正有用的「简历」吃掉。所以先看后面有没有词典词：
      //   - 紧挨着的下一个字就是词典词开头 → 跳过当前孤立字
      //   - 更远处有 → 先按双字收下当前词组，再让循环走到那个词
      //   - 都没有 → 不重叠双字兜底，避免单字噪声
      // 关键：必须用**重叠**双字（i+=1），否则前面的孤立字会把后续词错位。
      // 例：「24级软件工程…」若按不重叠切，会变成 级软/件工/程大…，「软件」整个消失。
      // 噪声由 IDF 自然压低，但召回不能丢——召回丢了就是"搜不到"。
      if (maxLen >= 2) {
        const pair = run.slice(i, i + 2);
        if (!STOP.has(pair)) tokens.push(pair);
      }
      i += 1;
    }
  }

  return { tokens, covered };
}

export function tokenize(input) {
  const text = normalize(input);
  if (!text) return [];
  const tokens = [];

  for (const word of text.match(ASCII) ?? []) {
    if (word.length >= 2 && !STOP.has(word)) tokens.push(word);
    // 混合串要拆出子段：用户敲「tm24」时，文件名里往往只有「24」。
    // 不拆的话整串永远匹配不上，看起来就是"搜了但没结果"。
    if (/[a-z]/i.test(word) && /\d/.test(word)) {
      for (const part of word.match(/[a-z]{2,}|\d{2,}/gi) ?? []) {
        const lower = part.toLowerCase();
        if (lower !== word && !STOP.has(lower)) tokens.push(lower);
      }
    }
  }

  for (const run of text.match(HAN) ?? []) {
    tokens.push(...segmentHan(run).tokens);
  }

  return tokens;
}

/** 同义 / 上位词 / 常见别名扩展 */
const SYNONYMS = {
  证件: ["身份证", "护照", "驾驶证", "签证"],
  身份: ["身份证", "护照", "证件"],
  钱: ["发票", "账单", "工资", "流水"],
  财务: ["发票", "账单", "工资", "流水", "报销"],
  合同: ["协议", "保密"],
  照片: ["图片", "截图", "相册"],
  备份: ["导出", "聊天记录", "dump"],
  密码: ["私钥", "凭证", "密码本"],
  录音: ["音频", "会议", "纪要"],
  公司: ["项目", "企业", "营业执照"],
  // 校园/专业缩写：学生文件名里大量用简称，用户也这么搜
  软工: ["软件工程", "软件"],
  计科: ["计算机科学", "计算机"],
  毕设: ["毕业设计"],
  课设: ["课程设计"],
};

/**
 * 同义扩展：保留原词，追加同义词，去重且不重复原词。
 * @param {string[]} tokens
 * @param {number} [maxPerToken]
 * @returns {string[]}
 */
export function expand(tokens, maxPerToken = 6) {
  const seen = new Set();
  const out = [];
  const push = (word) => {
    if (!word || seen.has(word)) return;
    seen.add(word);
    out.push(word);
  };

  for (const token of tokens) {
    push(token);
    for (const syn of SYNONYMS[token] ?? []) {
      if (out.filter((t) => (SYNONYMS[token] ?? []).includes(t)).length >= maxPerToken) break;
      push(syn);
    }
  }
  return out;
}

const TYPE_WORDS = [
  { type: "image", re: /图片|照片|截图|相册/ },
  { type: "video", re: /视频|影片|录像/ },
  { type: "audio", re: /音频|录音|声音/ },
  { type: "pdf", re: /\bpdf\b/ },
  { type: "doc", re: /文档|word|docx?|表格|excel/ },
  { type: "archive", re: /压缩包|归档|备份包|zip|rar/ },
  { type: "apk", re: /安装包|apk/ },
  { type: "code", re: /代码|源码/ },
];

const CATEGORY_WORDS = [
  { category: "财务", re: /发票|账单|工资|流水|报销|理财|银行/ },
  { category: "身份", re: /身份证|护照|签证|驾驶证|证件/ },
  { category: "法律", re: /合同|协议|保密|执照|判决|诉讼/ },
  { category: "生物识别", re: /指纹|人脸|虹膜|声纹/ },
  { category: "备份", re: /备份|导出|聊天记录|通讯录/ },
];

const SIZE_RE = /(大于|超过|高于|>|小于|低于|<)\s*(\d+(?:\.\d+)?)\s*(kb|mb|gb)/;

/**
 * 把自然语言查询解析成结构化约束 + 关键词。
 * @param {string} query
 * @returns {{keywords:string[], year:number|null, type:string|null, category:string|null, minSizeKB:number|null, maxSizeKB:number|null}}
 */
export function parseQuery(query) {
  const text = normalize(query);
  const year = (() => {
    if (/去年/.test(text)) return new Date().getFullYear() - 1;
    if (/前年/.test(text)) return new Date().getFullYear() - 2;
    if (/今年/.test(text)) return new Date().getFullYear();
    const explicit = text.match(/(20\d{2})\s*年?/);
    return explicit ? Number(explicit[1]) : null;
  })();

  const type = TYPE_WORDS.find((t) => t.re.test(text))?.type ?? null;
  const category = CATEGORY_WORDS.find((c) => c.re.test(text))?.category ?? null;

  // 「2025年11月」「去年11月」里的月份；单独一个数字月份不算，避免误伤
  const monthMatch = text.match(/(\d{1,2})\s*月/);
  let month = monthMatch ? Number(monthMatch[1]) : null;
  if (month !== null && (month < 1 || month > 12)) month = null;

  let minSizeKB = null;
  let maxSizeKB = null;
  const size = text.match(SIZE_RE);
  if (size) {
    const value = Number(size[2]) * (size[3] === "gb" ? 1024 * 1024 : size[3] === "mb" ? 1024 : 1);
    if (/大于|超过|高于|>/.test(size[1])) minSizeKB = Math.round(value);
    else maxSizeKB = Math.round(value);
  }

  return { keywords: tokenize(query), year, month, type, category, minSizeKB, maxSizeKB };
}

/**
 * 本地意图识别：没有配大模型时，也能分清「这是要我找文件、看统计、看风险，还是出报告」。
 *
 * 只影响提示与建议，**不改变任何排序分值**——可解释的前提是「界面说的」等于「真跑的」。
 * 万一判错，代价只是多一句提示，不是错的结果。
 */
const INTENT_CUES = [
  {
    intent: "report",
    weight: 1.4,
    words: ["报告", "导出", "汇报", "存档", "打印", "总结"],
  },
  {
    intent: "advice",
    weight: 1.2,
    words: ["建议", "风险", "注意", "要不要", "该不该", "清理", "泄露", "隐私", "安全", "合规", "危险"],
  },
  {
    intent: "analyze",
    weight: 1.2,
    words: ["多少", "几个", "多大", "占用", "统计", "分布", "汇总", "总数", "排名", "最多", "最少", "趋势", "占比"],
  },
  {
    intent: "search",
    weight: 1.0,
    words: ["找", "搜", "查", "列出", "显示", "有没有", "在哪", "打开", "看看", "筛选"],
  },
];

export const INTENT_LABELS = {
  search: "找文件",
  analyze: "看统计",
  advice: "看风险",
  report: "出报告",
};

/**
 * @param {string} query
 * @returns {{intent:"search"|"analyze"|"advice"|"report", label:string, hits:string[], confidence:number}}
 */
export function classifyIntent(query) {
  const text = normalize(query ?? "");
  const scores = { search: 0, analyze: 0, advice: 0, report: 0 };
  const hits = { search: [], analyze: [], advice: [], report: [] };

  for (const cue of INTENT_CUES) {
    for (const word of cue.words) {
      if (!text.includes(word)) continue;
      scores[cue.intent] += cue.weight;
      hits[cue.intent].push(word);
    }
  }

  let best = "search";
  for (const intent of ["analyze", "advice", "report"]) {
    if (scores[intent] > scores[best]) best = intent;
  }

  // 一个线索都没命中时按「找文件」处理，并标明是缺省判断
  const total = Object.values(scores).reduce((sum, value) => sum + value, 0);
  return {
    intent: best,
    label: INTENT_LABELS[best],
    hits: hits[best],
    confidence: total > 0 ? Number((scores[best] / total).toFixed(2)) : 0,
  };
}

/** Levenshtein 距离（用于错字纠正） */
function editDistance(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i += 1) {
    const cur = [i];
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = cur;
  }
  return prev[n];
}

/**
 * 查询纠错：离词典里某个词一个编辑距离时，给出建议；差太远就不猜。
 * @param {string} query
 * @returns {string|null}
 */
export function suggestCorrection(query) {
  const text = normalize(query).replace(/\s+/g, "");
  if (text.length < 2) return null;
  if (DICT.has(text)) return null;

  // 已经能被词典完整切分的，是合法查询，不是错字（例：去年的发票 → 去年的 + 发票）
  const han = (text.match(HAN) ?? []).join("");
  if (han.length > 0) {
    const { covered } = segmentHan(han);
    if (covered >= han.length) return null;
  }

  let best = null;
  let bestDistance = Infinity;
  for (const word of DICT) {
    if (Math.abs(word.length - text.length) > 2) continue;
    if (text.includes(word)) continue; // 不把查询自身的片段当成纠错
    const distance = editDistance(text, word);
    if (distance < bestDistance || (distance === bestDistance && best && word.length > best.length)) {
      best = word;
      bestDistance = distance;
    }
  }

  const threshold = text.length <= 2 ? 1 : 2;
  return best !== null && bestDistance <= threshold ? best : null;
}
