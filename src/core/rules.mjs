/**
 * 规则层：敏感分级 + 文件类型映射。
 * 每条判定都带回「命中了哪条规则」，界面据此展示证据（这是本项目的主张之一）。
 */
import { normalize } from "./text.mjs";

/** 分级规则：自上而下匹配，命中即停 */
const LEVEL_RULES = [
  {
    level: "L4",
    label: "身份/生物识别凭证",
    re: /身份证|身份証|idcard|id_card|护照|passport|签证|visa|指纹|fingerprint|人脸|虹膜|声纹|私钥|private.?key|keystore|密码本|银行卡|bankcard|信用卡|社保|病历|体检/,
    tags: ["身份", "生物识别"],
  },
  {
    level: "L3",
    label: "合同/财务/备份",
    re: /合同|协议|保密|流水|statement|工资|salary|账单|bill|发票|invoice|营业执照|证书|certificate|通讯录|contact|备份|backup|dump|导出|聊天记录|简历/,
    tags: ["法律", "财务", "备份"],
  },
  {
    level: "L2",
    label: "工作与日常记录",
    re: /截图|screenshot|周报|report|录音|会议|纪要|验证码|密码/,
    tags: ["备份"],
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
 * @param {string} name
 * @param {string} [path]
 * @returns {{level:"L1"|"L2"|"L3"|"L4", rule:string|null, tags:string[]}}
 */
export function classify(name, path = "") {
  const text = normalize(`${name} ${path}`);
  const tags = TAG_RULES.filter((t) => t.re.test(text)).map((t) => t.tag);

  for (const rule of LEVEL_RULES) {
    if (rule.re.test(text)) {
      return {
        level: rule.level,
        rule: rule.label,
        tags: tags.length > 0 ? tags : rule.tags.filter((t) => rule.tags.includes(t)),
      };
    }
  }
  return { level: "L1", rule: null, tags };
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
