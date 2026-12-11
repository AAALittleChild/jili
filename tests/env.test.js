/**
 * 内置浏览器识别的测试。
 *
 * 误判的代价很具体：把正常 Chrome 用户当成"微信里打开"，会弹一个没用的横幅。
 */
import assert from "node:assert/strict";
import { detectInAppBrowser } from "../src/core/env.js";

let pass = 0;
const failures = [];
function test(name, fn) {
  try {
    fn();
    pass += 1;
    console.log(`✔ ${name}`);
  } catch (error) {
    failures.push({ name, message: error.message });
    console.log(`✘ ${name}\n    ${String(error.message).split("\n")[0]}`);
  }
}

const WECHAT_ANDROID =
  "Mozilla/5.0 (Linux; Android 13; PGT-AN20 Build/TP1A.220905.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/107.0.5304.141 Mobile Safari/537.36 MicroMessenger/8.0.40.2420(0x28002851) WeChat/arm64 Weixin NetType/5G";

const CHROME_ANDROID =
  "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";

const SAFARI_IOS =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1";

const CHROME_DESKTOP =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

test("识别微信", () => {
  const result = detectInAppBrowser(WECHAT_ANDROID);
  assert.equal(result.inApp, true);
  assert.equal(result.name, "微信");
});

test("识别企业微信（优先于普通微信）", () => {
  const ua = `${WECHAT_ANDROID} wxwork/4.1.0`;
  assert.equal(detectInAppBrowser(ua).name, "企业微信");
});

test("识别 QQ / 微博 / 支付宝 / 钉钉 / 飞书 / 小红书", () => {
  assert.equal(detectInAppBrowser("Mozilla/5.0 Android QQ/8.9.70").name, "QQ");
  assert.equal(detectInAppBrowser("Mozilla/5.0 Weibo/13.0").name, "微博");
  assert.equal(detectInAppBrowser("Mozilla/5.0 AlipayClient/10.3").name, "支付宝");
  assert.equal(detectInAppBrowser("Mozilla/5.0 DingTalk/7.0").name, "钉钉");
  assert.equal(detectInAppBrowser("Mozilla/5.0 Lark/6.0").name, "飞书");
  assert.equal(detectInAppBrowser("Mozilla/5.0 XHS/7.0").name, "小红书");
});

test("正常 Chrome / Safari 不误判", () => {
  assert.equal(detectInAppBrowser(CHROME_ANDROID).inApp, false);
  assert.equal(detectInAppBrowser(SAFARI_IOS).inApp, false);
  assert.equal(detectInAppBrowser(CHROME_DESKTOP).inApp, false);
});

test("空 UA 与非法输入不抛错", () => {
  assert.equal(detectInAppBrowser("").inApp, false);
  assert.equal(detectInAppBrowser(null).inApp, false);
  assert.equal(detectInAppBrowser(undefined).inApp, false);
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
