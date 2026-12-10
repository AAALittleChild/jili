/**
 * 目录适配器：把「设备的文件系统」变成内核认识的扁平文件清单。
 *
 * PC 端用 File System Access API（Chrome/Edge）。
 * Android 端以后写一个 SAF 版本，只要同样返回这个形状，内核不用改。
 */
import { mapType } from "../core/rules.mjs";

export const MAX_FILES = 5000;

export function supportsDirectoryPicker() {
  return typeof window !== "undefined" && typeof window.showDirectoryPicker === "function";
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
        const top = prefix.split("/").filter(Boolean)[0];
        files.push({
          id: path,
          name: entry.name,
          path,
          location: top ?? "根目录",
          type: mapType(entry.name),
          mime: file.type || "",
          sizeKB: Math.max(1, Math.round(file.size / 1024)),
          modifiedAt: formatDate(file.lastModified),
        });
      }
    }
  }

  await walk(root, "");
  return { files, truncated, source: root.name };
}
