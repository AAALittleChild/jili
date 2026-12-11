/**
 * 目录适配器：把「设备的文件系统」变成内核认识的扁平文件清单。
 *
 * PC 端用 File System Access API（Chrome/Edge）。
 * Android 端以后写一个 SAF 版本，只要同样返回这个形状，内核不用改。
 */
import { mapType } from "../core/rules.js";
import { locationLabel } from "../core/place.js";

export const MAX_FILES = 5000;

export function supportsDirectoryPicker() {
  return typeof window !== "undefined" && typeof window.showDirectoryPicker === "function";
}

/** 移动端浏览器：既没有 File System Access，也不支持 webkitdirectory */
export function isMobileBrowser() {
  const ua = typeof navigator !== "undefined" ? String(navigator.userAgent ?? "") : "";
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
}

/**
 * 兼容回退：把 <input type="file"> 选出的 File 列表转成扁平清单。
 * 桌面 Firefox 走 webkitdirectory（能选文件夹），手机走多选文件（没有目录概念）。
 *
 * @param {Iterable<File>|FileList} input
 * @returns {{files:object[], truncated:boolean, blobs:Map<string,File>}}
 */
export function filesFromInput(input) {
  const list = Array.from(input ?? []);
  const truncated = list.length > MAX_FILES;
  const blobs = new Map();
  const files = list.slice(0, MAX_FILES).map((file) => {
    const relative = file.webkitRelativePath || file.name;
    const parts = relative.split("/").filter(Boolean);
    const top = parts.length > 1 ? parts[0] : "根目录";
    blobs.set(relative, file);
    return {
      id: relative,
      name: file.name,
      path: relative,
      location: top,
      locationLabel: locationLabel(top),
      type: mapType(file.name),
      mime: file.type || "",
      sizeKB: Math.max(1, Math.round(file.size / 1024)),
      modifiedAt: formatDate(file.lastModified),
    };
  });
  return { files, truncated, blobs };
}

function formatDate(ms) {
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * 让用户选一个目录，递归读出文件清单。
 * 超过 MAX_FILES 会截断并如实上报（失败模式已写进规格）。
 * @returns {Promise<{files:object[], truncated:boolean, source:string}>}
 */
export async function pickDirectory() {
  if (!supportsDirectoryPicker()) {
    throw new Error("当前浏览器不支持选择本地目录（请用 Chrome 或 Edge），先用示例数据也可以。");
  }
  const root = await window.showDirectoryPicker({ mode: "read" });
  const files = [];
  const blobs = new Map();
  let truncated = false;

  async function walk(dir, prefix) {
    for await (const entry of dir.values()) {
      if (files.length >= MAX_FILES) {
        truncated = true;
        return;
      }
      if (entry.kind === "directory") {
        await walk(entry, `${prefix}${entry.name}/`);
      } else {
        const file = await entry.getFile();
        const path = `${prefix}${entry.name}`;
        blobs.set(path, file);
        const top = prefix.split("/").filter(Boolean)[0];
        files.push({
          id: path,
          name: entry.name,
          path,
          location: top ?? "根目录",
          locationLabel: locationLabel(top),
          type: mapType(entry.name),
          mime: file.type || "",
          sizeKB: Math.max(1, Math.round(file.size / 1024)),
          modifiedAt: formatDate(file.lastModified),
        });
      }
    }
  }

  await walk(root, "");
  return { files, truncated, source: root.name, blobs };
}
