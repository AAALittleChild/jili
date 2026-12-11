/**
 * 规则层：敏感分级 + 文件类型映射。
 * 每条判定都带回「命中了哪条规则」，界面据此展示证据（这是本项目的主张之一）。
 */
import { normalize } from "./text.js";

/** 分级规则：自上而下匹配，命中即停 */
const LEVEL_RULES = [
  {
    level: "L4",
    label: "身份/生物识别凭证",
    re: /身份证|身份証|idcard|id_card|护照|passport|签证|visa|指纹|fingerprint|人脸|虹膜|声纹|私钥|private.?key|keystore|密码本|银行卡|bankcard|信用卡|社保|病历|体检/,
  },
  {
    level: "L3",
    label: "合同/财务/备份",
    re: /合同|协议|保密|流水|statement|工资|salary|账单|bill|发票|invoice|营业执照|证书|certificate|通讯录|contact|备份|backup|dump|导出|聊天记录|简历/,
  },
  {
    level: "L2",
    label: "工作与日常记录",
    re: /截图|screenshot|周报|report|录音|会议|纪要|验证码|密码/,
  },
];

/** 语义标签规则（与分级解耦：分级看风险，标签看内容） */
const TAG_RULES = [
  { tag: "身份", re: /身份证|护照|签证|驾驶证|行驶证|证件/ },
  { tag: "财务", re: /银行|工资|流水|账单|发票|报销|存款|理财/ },
  { tag: "生物识别", re: /指纹|人脸|虹膜|声纹/ },
  { tag: "法律", re: /合同|协议|保密|执照|证书|判决|诉讼/ },
  { tag: "备份", re: /备份|导出|聊天记录|通讯录|归档/ },
];

const EXT_TYPE = {
  jpg: "image", jpeg: "image", png: "image", gif: "image", webp: "image", heic: "image", bmp: "image",
  pdf: "pdf",
  doc: "doc", docx: "doc", txt: "doc", csv: "doc", xls: "doc", xlsx: "doc", ppt: "doc", pptx: "doc", md: "doc",
  mp3: "audio", m4a: "audio", wav: "audio", flac: "audio", aac: "audio", ogg: "audio",
  mp4: "video", mov: "video", mkv: "video", avi: "video", webm: "video",
  zip: "archive", rar: "archive", "7z": "archive", gz: "archive", tar: "archive", db: "archive", dat: "archive",
  apk: "apk", aab: "apk",
  js: "code", ts: "code", mjs: "code", py: "code", java: "code", json: "code", xml: "code", html: "code", css: "code",
};

/**
 * 判定敏感等级、命中规则与语义标签。
 * 自定义规则优先于内建规则：用户自己说了算。
 * @param {string} name
 * @param {string} [path]
 * @returns {{level:"L1"|"L2"|"L3"|"L4", rule:string|null, tags:string[]}}
 */
export function classify(name, path = "") {
  const text = normalize(`${name} ${path}`);
  const tags = TAG_RULES.filter((t) => t.re.test(text)).map((t) => t.tag);

  for (const rule of customRules) {
    const hit = rule.words.find((word) => word && text.includes(normalize(word)));
    if (hit) {
      return { level: rule.level, rule: `自定义：${hit}`, tags };
    }
  }

  for (const rule of LEVEL_RULES) {
    if (rule.re.test(text)) {
      return {
        level: rule.level,
        rule: rule.label,
        // 标签只来自 TAG_RULES：等级高≠内容属于该类别。
        // 曾经的兜底（tags 为空就套用等级规则的全部标签）会让「简历」被当成财务文件。
        tags,
      };
    }
  }
  return { level: "L1", rule: null, tags };
}

/* --------------------------------------------------------------------------
 * 自定义规则
 * 格式：每行「等级 关键词,关键词」，# 开头是注释。
 * ------------------------------------------------------------------------ */

let customRules = [];

/**
 * 解析用户写的规则文本。
 * @param {string} text
 * @returns {{rules:{level:string, words:string[]}[], errors:string[]}}
 */
export function parseRules(text) {
  const rules = [];
  const errors = [];
  const lines = String(text ?? "").split(/\r?\n/);

  lines.forEach((raw, index) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;

    const match = line.match(/^(L[1-4])\s*[:：]?\s*(.+)$/i);
    if (!match) {
      errors.push(`第 ${index + 1} 行：等级应为 L1–L4，原文「${line}」`);
      return;
    }

    const words = match[2]
      .split(/[,，、\s]+/)
      .map((word) => word.trim())
      .filter(Boolean);

    if (words.length === 0) {
      errors.push(`第 ${index + 1} 行：没有写关键词`);
      return;
    }

    rules.push({ level: match[1].toUpperCase(), words });
  });

  return { rules, errors };
}

/** 设置当前生效的自定义规则（只接受合法结构，防止脏数据进来） */
export function setCustomRules(rules) {
  customRules = Array.isArray(rules)
    ? rules
        .filter(
          (rule) =>
            rule &&
            /^L[1-4]$/.test(String(rule.level)) &&
            Array.isArray(rule.words) &&
            rule.words.length > 0,
        )
        .map((rule) => ({ level: rule.level, words: rule.words.map(String) }))
    : [];
  // 规则变了，先前的分类缓存必须作废
  rulesVersion += 1;
  classifyCache = new WeakMap();
}

/** 当前生效的自定义规则 */
export function getCustomRules() {
  return customRules;
}

/** 规则版本号：缓存用来判断是否失效 */
let rulesVersion = 0;

export function getRulesVersion() {
  return rulesVersion;
}

/** 按文件对象缓存分类结果，避免每次检索都重新跑正则 */
let classifyCache = new WeakMap();

/**
 * 带缓存的 classify。缓存键是「文件对象 + 文件名/路径 + 规则版本」，
 * 任何一项变了都会重算。
 * @param {{name?:string, path?:string}} file
 * @returns {{level:string, rule:string|null, tags:string[]}}
 */
export function classifyFile(file) {
  const name = file?.name ?? "";
  const path = file?.path ?? "";
  const signature = `${name}\u0000${path}\u0000${rulesVersion}`;

  if (file && typeof file === "object") {
    const cached = classifyCache.get(file);
    if (cached && cached.signature === signature) return cached.meta;
  }

  const meta = classify(name, path);

  if (file && typeof file === "object") {
    classifyCache.set(file, { signature, meta });
  }
  return meta;
}

/**
 * 扩展名 → 文件类型。大小写不敏感，未知归 other。
 * @param {string} name
 * @returns {string}
 */
export function mapType(name) {
  const dot = name.lastIndexOf(".");
  if (dot < 0) return "other";
  const ext = name.slice(dot + 1).toLowerCase();
  return EXT_TYPE[ext] ?? "other";
}

/** 类型的可读中文词，用于让「视频」这类查询能命中类型本身 */
export const TYPE_LABEL = {
  image: "图片",
  video: "视频",
  audio: "音频",
  pdf: "pdf",
  doc: "文档",
  archive: "压缩包",
  apk: "安装包",
  code: "代码",
  other: "其他",
};

/** 等级权重，供融合排序使用 */
export const LEVEL_WEIGHT = { L4: 1, L3: 0.8, L2: 0.5, L1: 0 };
