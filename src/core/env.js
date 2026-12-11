/**
 * 运行环境识别：判断是否在「App 内置浏览器」里打开。
 *
 * 为什么需要：微信/QQ/微博这些内置 webview 既不支持 PWA 安装，
 * 又把文件选择框换成图片选择器。这不是 bug，是宿主限制——
 * 但用户不知道，只会觉得"你这应用坏了"。所以要主动告诉他怎么出去。
 */

const IN_APP_BROWSERS = [
  // 顺序有意义：企业微信的 UA 里也带 MicroMessenger，必须先匹配更具体的
  { name: "企业微信", pattern: /wxwork/i },
  { name: "微信", pattern: /MicroMessenger/i },
  { name: "QQ", pattern: /\sQQ\/|QQBrowser\/.*QQ\//i },
  { name: "微博", pattern: /Weibo/i },
  { name: "支付宝", pattern: /AlipayClient/i },
  { name: "钉钉", pattern: /DingTalk/i },
  { name: "飞书", pattern: /Lark\/|Feishu/i },
  { name: "小红书", pattern: /XHS\/|xiaohongshu/i },
  { name: "百度", pattern: /baiduboxapp/i },
  { name: "UC", pattern: /UCBrowser/i },
];

/**
 * @param {string} userAgent
 * @returns {{inApp:boolean, name:string}}
 */
export function detectInAppBrowser(userAgent = "") {
  const ua = String(userAgent ?? "");
  for (const browser of IN_APP_BROWSERS) {
    if (browser.pattern.test(ua)) return { inApp: true, name: browser.name };
  }
  return { inApp: false, name: "" };
}
