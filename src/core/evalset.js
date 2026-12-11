/**
 * 评测集的**唯一来源**：14 条人工标注查询 + 14 个内置文件。
 *
 * 为什么要单独抽出来：
 *  - 之前这 14 条查询硬编码在 `scripts/evaluate.mjs` 里，评测集没有实体，
 *    改代码就等于改数据集，账本里的「冻结」只是名义上的；
 *  - 现在评测脚本、快照导出、测试都从这一处取，改动会在 diff 里显形。
 *
 * 仍然是自建小样本（答辩必须主动说明），不是公开基准。
 */

export const EVAL_SET_ID = "eval-14q@v1";

/** @returns {{query:string, expect:string}[]} */
export function evalCases(now = new Date()) {
  const year = now.getFullYear();
  return [
    { query: "身份证", expect: "身份证_正面.jpg" },
    { query: "护照", expect: "护照_信息页.jpg" },
    { query: "工资流水", expect: "工商银行_工资流水.pdf" },
    { query: "购房合同", expect: "购房合同_2024版.pdf" },
    { query: "微信备份", expect: "微信聊天记录备份.db" },
    { query: "去年的发票", expect: `发票_北京出差_${year - 1}-11.pdf` },
    { query: "视频", expect: "演示视频_产品原型.mp4" },
    { query: "大于100MB的视频", expect: "演示视频_产品原型.mp4" },
    { query: "录音", expect: "录音_会议纪要.m4a" },
    { query: "验证码", expect: "验证码截图_0628.png" },
    { query: "指纹", expect: "指纹_录入数据.dat" },
    { query: "保密协议", expect: "公司保密协议.pdf" },
    { query: "找工作用的简历", expect: "简历_2025版.docx" },
    { query: "项目周报", expect: "项目周报_W27.pdf" },
  ];
}
