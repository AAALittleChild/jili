/**
 * 原生桥的网页侧适配层。
 *
 * 只有装进 APK（WebView 壳）时才存在 window.JiiliBridge；
 * 在浏览器里打开时这里全部返回"不可用"，网页行为不变。
 *
 * 数据边界：桥只做只读操作——列文件、读单个文件的字节。
 * 不删除、不写入、不上传。
 */
import { mapType } from "../core/rules.js";

/** 桥是否可用 */
export function hasNative() {
  return typeof window !== "undefined" && Boolean(window.JiiliBridge);
}

/** OCR 桥（ML Kit 中文识别）是否可用 */
export function hasOcr() {
  return typeof window !== "undefined" && Boolean(window.JiiliOcr);
}

/** 这些扩展名可以交给 OCR（图片没有文字层，只能看图） */
export function isImageName(name) {
  return /\.(jpe?g|png|webp|bmp|gif|heic|heif)$/i.test(String(name ?? ""));
}

/**
 * 识别一张图片里的文字（仅 APK 内可用；全程本机）。
 * @param {string} uri
 * @returns {Promise<{text:string, error?:string, message?:string}>}
 */
export async function ocrImage(uri) {
  if (!hasOcr()) return { text: "", error: "no-ocr" };
  try {
    const data = parseNative(window.JiiliOcr.recognize(uri));
    if (data.error) return { text: "", error: data.error, message: data.message };
    return { text: String(data.text ?? "") };
  } catch (error) {
    return { text: "", error: "ocr", message: String(error) };
  }
}

function bridge() {
  return hasNative() ? window.JiiliBridge : null;
}

/** 把桥返回的 JSON 字符串解析成对象；坏数据一律当成错误，不抛 */
export function parseNative(json) {
  try {
    const data = JSON.parse(String(json ?? ""));
    if (data && typeof data === "object") return data;
    return { error: "bad-json" };
  } catch {
    return { error: "bad-json" };
  }
}

/** 目录名：从路径里取父级，取不到就写"手机" */
export function locationOf(path, name) {
  const text = String(path ?? "");
  const cut = text.lastIndexOf("/");
  if (cut <= 0) return "手机";
  const parent = text.slice(0, cut);
  const last = parent.slice(parent.lastIndexOf("/") + 1);
  return last || "手机";
}

/**
 * 把桥返回的文件条目转成内核认识的记录。
 * @param {{uri?:string,name?:string,path?:string,sizeKB?:number,modifiedAt?:string,mime?:string}[]} files
 * @param {string} [source]
 * @returns {object[]}
 */
export function toRecords(files, source = "手机扫描") {
  const list = Array.isArray(files) ? files : [];
  return list
    .filter((item) => item && typeof item.name === "string" && item.name.length > 0)
    .map((item, index) => {
      const name = item.name;
      const path = item.path || item.uri || name;
      return {
        id: item.uri || `${source}/${index}/${name}`,
        name,
        path,
        location: locationOf(path, name),
        type: mapType(name),
        mime: item.mime ?? "",
        sizeKB: Math.max(0, Number(item.sizeKB) || 0),
        modifiedAt: item.modifiedAt || "",
      };
    });
}

/**
 * 一个"懒读取"的 blob：只有真要抽正文时才通过桥取字节。
 * 形状与 File 兼容（size / arrayBuffer），所以抽取流程不用改。
 * @param {string} uri
 * @param {number} sizeKB
 */
export function lazyBlob(uri, sizeKB) {
  return {
    size: Math.max(0, Number(sizeKB) || 0) * 1024,
    async arrayBuffer() {
      const result = parseNative(await bridge().readBase64(uri, 8 * 1024 * 1024));
      if (result.error) throw new Error(result.message || result.error);
      const binary = atob(String(result.base64 ?? ""));
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      return bytes.buffer;
    },
  };
}

/**
 * 扫描手机（MediaStore）。
 * @returns {Promise<{files:object[], truncated:boolean, error?:string, message?:string}>}
 */
export async function scanDevice() {
  if (!hasNative()) return { files: [], truncated: false, error: "no-native" };

  if (!bridge().hasPermission()) {
    const granted = await requestPermission();
    if (!granted) {
      return { files: [], truncated: false, error: "permission", message: "没有授予媒体读取权限" };
    }
  }

  return parseNative(await bridge().scanMedia());
}

/** 请求权限，并等待原生回调 */
export function requestPermission() {
  return new Promise((resolve) => {
    const previous = window.__jiiliNative?.onPermission;
    window.__jiiliNative = window.__jiiliNative ?? {};
    window.__jiiliNative.onPermission = (json) => {
      window.__jiiliNative.onPermission = previous;
      resolve(Boolean(parseNative(json).granted));
    };
    try {
      bridge().requestPermission();
    } catch {
      resolve(false);
    }
  });
}

/** 打开系统目录选择器（SAF），返回文件列表 */
export function pickTree() {
  return new Promise((resolve) => {
    window.__jiiliNative = window.__jiiliNative ?? {};
    window.__jiiliNative.onTree = (json) => {
      const data = parseNative(json);
      if (data.canceled) resolve({ files: [], canceled: true });
      else resolve(data);
    };
    try {
      bridge().pickTree();
    } catch (error) {
      resolve({ files: [], error: "picker", message: String(error) });
    }
  });
}
