/**
 * 乱命名评测集（eval-messy-13q@v1）—— 新主线的**专用尺子**。
 *
 * 为什么必须单建一套：
 *  旧的 `eval-14q@v1` 里，文件名本身就含查询词（「身份证_正面.jpg」），
 *  证明的是"文件名检索"。新主线要证明的是「文件名毫无信息时，靠内容还能命中」，
 *  两者不是同一道题，不能拿旧数字背书。
 *
 * 数据性质（必须如实说明）：
 *  - 文件名取自真机常见形态：`IMG_20260312_142233.jpg`、`mmexport…`、
 *    `Screenshot_…`、纯随机串；
 *  - 内容文本是**人工撰写的"模拟 OCR / 正文"**，不是真机 OCR 输出。
 *    它验证的是「内容进了索引后能不能被语义词召回」，不验证 OCR 识别率；
 *  - 13 个文件、13 条查询，样本很小，属自测性质，不是公开基准。
 */

export const CONTENT_EVAL_ID = "eval-messy-13q@v1";

const make = (name, location, type, sizeKB, content) => ({
  id: `/storage/emulated/0/${location}/${name}`,
  name,
  path: `/storage/emulated/0/${location}/${name}`,
  location,
  locationLabel: location,
  type,
  mime: "",
  sizeKB,
  modifiedAt: "2026-03-12 14:22",
  content,
});

/** 文件本体：名字全是"没有信息"的那一类 */
export const MESSY_FILES = [
  make("IMG_20260312_142233.jpg", "DCIM", "image", 2400, "中华人民共和国 居民身份证 姓名 张三 公民身份号码 110105199001011234 签发机关 北京市公安局 有效期限 2019-2029 住址 北京市朝阳区"),
  make("mmexport1712345678901.jpg", "WeChat", "image", 820, "电子发票 发票号码 24412345 开票日期 2025-11-08 销售方 北京某某酒店 金额 1280.00 住宿费 报销凭证"),
  make("Screenshot_2026-03-12-14-22-33.png", "Pictures", "image", 410, "招商银行 转账成功 付款账户 尾号6225 收款人 李四 金额 5000.00 附言 房租"),
  make("ihfuahguighawiul.pdf", "Download", "pdf", 1300, "房屋租赁合同 甲方 王五 乙方 张三 租金 每月4500元 押金 9000元 租期 一年 自2025年9月1日 签署日期 2025-09-01"),
  make("a8f7c6d5e4b3.pdf", "Download", "pdf", 640, "保密协议 甲方 某某科技有限公司 乙方 张三 保密期限 三年 竞业限制 签署日期 2024-06-15"),
  make("wx_camera_1712345678.jpg", "WeChat", "image", 1900, "中华人民共和国 护照 护照号码 E12345678 姓名 张三 签发机关 国家移民管理局 有效期至 2030-05-01"),
  make("hw_20250918_1.docx", "Documents", "doc", 96, "项目周报 第38周 本周进展 接口联调 下周计划 灰度发布 风险 排期紧张 负责人 张三"),
  make("qwe123asd.jpg", "DCIM", "image", 1500, "机动车驾驶证 姓名 张三 准驾车型 C1 有效期限 2024-2030 档案编号 110105001234"),
  make("9f8e7d6c5b4a.png", "Pictures", "image", 300, "社会保险 缴费记录 养老保险 医疗保险 失业保险 个人账户 缴费基数 2025年度"),
  make("upload_20251102.pdf", "Download", "pdf", 210, "送货单 客户 某某超市 商品 单价 数量 合计金额 签收人 日期 2025-11-02"),
  make("tmp_9a8b7c.jpg", "Pictures", "image", 780, "门诊病历 主诉 头痛 诊断 上呼吸道感染 处方 布洛芬 医生 李医生 复诊"),
  make("Screenshot_2026-01-05-09-11-22.png", "Pictures", "image", 160, "验证码 835192 登录 支付宝 请勿告知他人 5分钟内有效"),
  make("xk2j9f0s.pdf", "Download", "pdf", 340, "简历 姓名 张三 教育经历 暨南大学 软件工程 工作经历 项目经验 技能 手机号"),
];

/** 文件 id → 内容文本（模拟"已抽取的正文 / OCR 结果"） */
export function messyContents() {
  return new Map(MESSY_FILES.map((file) => [file.id, file.content]));
}

/**
 * 13 条查询：每条都能在**内容**里找到词，但**文件名里一个字都没有**。
 * @returns {{query:string, expect:string}[]}
 */
export function messyCases() {
  return [
    { query: "身份证", expect: "IMG_20260312_142233.jpg" },
    { query: "发票", expect: "mmexport1712345678901.jpg" },
    { query: "转账", expect: "Screenshot_2026-03-12-14-22-33.png" },
    { query: "租赁合同", expect: "ihfuahguighawiul.pdf" },
    { query: "保密协议", expect: "a8f7c6d5e4b3.pdf" },
    { query: "护照", expect: "wx_camera_1712345678.jpg" },
    { query: "项目周报", expect: "hw_20250918_1.docx" },
    { query: "驾驶证", expect: "qwe123asd.jpg" },
    { query: "养老保险", expect: "9f8e7d6c5b4a.png" },
    { query: "送货单", expect: "upload_20251102.pdf" },
    { query: "病历", expect: "tmp_9a8b7c.jpg" },
    { query: "验证码", expect: "Screenshot_2026-01-05-09-11-22.png" },
    { query: "简历", expect: "xk2j9f0s.pdf" },
  ];
}
