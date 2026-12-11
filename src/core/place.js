/**
 * 目录语义映射：把系统目录名翻成人话，并让这层语义参与检索。
 *
 * 为什么单独一层：
 *  - 用户说「找微信收到的合同」，命中的其实是路径里的 WeChat/Tencent 目录；
 *  - 直接拿原始目录名分词，中文用户搜不到，英文目录名又淹没在噪音里。
 *
 * 只做映射，不做猜测：映射表命不中就原样返回，不编造位置。
 */

const PLACE_RULES = [
  { label: "下载", re: /^(download|downloads|下载|下载文件)$/i },
  { label: "相册", re: /^(dcim|camera|pictures?|photos?|相册|图片|照片)$/i },
  { label: "文档", re: /^(documents?|docs?|文档)$/i },
  { label: "桌面", re: /^(desktop|桌面)$/i },
  { label: "音频", re: /^(music|audio|sounds?|音频|录音)$/i },
  { label: "视频", re: /^(movies?|videos?|视频|影片)$/i },
  { label: "微信缓存", re: /^(wechat|micromsg|tencent|微信|腾讯)$/i },
  { label: "应用数据", re: /^(android|data|obb|应用缓存|应用数据)$/i },
  { label: "私有目录", re: /^(files?|private)$/i },
  { label: "压缩包", re: /^(archives?|zips?|压缩包)$/i },
];

/**
 * @param {string} raw 顶层目录名（可能为空）
 * @returns {string} 人类可读位置；映射不到就原样返回
 */
export function locationLabel(raw) {
  const name = String(raw ?? "").trim();
  if (!name) return "根目录";
  for (const rule of PLACE_RULES) {
    if (rule.re.test(name)) return rule.label;
  }
  return name;
}

/** 是否发生了映射（界面据此决定要不要同时展示原始目录名） */
export function isMapped(raw) {
  return locationLabel(raw) !== String(raw ?? "").trim();
}
