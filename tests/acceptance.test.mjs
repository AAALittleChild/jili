/**
 * 验收测试（对应规格「验收标准 2」）：
 * 至少 10 条自然语言查询，能在 Top-3 里命中人工标注的那个文件。
 *
 * 注意：这是回归保护用的冒烟测试，不是作品集里的 Recall@5/MRR 评测表
 * （那份已明确列为非目标，不做）。
 */
import assert from "node:assert/strict";
import { search } from "../src/core/index.mjs";
import { SAMPLE_FILES } from "./fixtures.mjs";

const YEAR = new Date().getFullYear();

const CASES = [
  { query: "身份证", expect: "身份证_正面.jpg" },
  { query: "护照", expect: "护照_信息页.jpg" },
  { query: "工资流水", expect: "工商银行_工资流水.pdf" },
  { query: "购房合同", expect: "购房合同_2024版.pdf" },
  { query: "微信备份", expect: "微信聊天记录备份.db" },
  { query: "去年的发票", expect: `发票_北京出差_${YEAR - 1}-11.pdf` },
  { query: "视频", expect: "演示视频_产品原型.mp4" },
  { query: "大于100MB的视频", expect: "演示视频_产品原型.mp4" },
  { query: "录音", expect: "录音_会议纪要.m4a" },
  { query: "验证码", expect: "验证码截图_0628.png" },
  { query: "指纹", expect: "指纹_录入数据.dat" },
  { query: "保密协议", expect: "公司保密协议.pdf" },
  { query: "找工作用的简历", expect: "简历_2025版.docx" },
  { query: "项目周报", expect: "项目周报_W27.pdf" },
];

let pass = 0;
const failures = [];

for (const { query, expect } of CASES) {
  const { results } = search(SAMPLE_FILES, query);
  const top3 = results.slice(0, 3).map((r) => r.file.name);
  if (top3.includes(expect)) {
    pass += 1;
    console.log(`✔ ${query}  →  ${expect}`);
  } else {
    failures.push({ query, expect, top3 });
    console.log(`✘ ${query}  →  期望 ${expect}，Top-3 实际 ${JSON.stringify(top3)}`);
  }
}

console.log(`\n${pass}/${CASES.length} 命中 Top-3`);
if (failures.length > 0) process.exit(1);
