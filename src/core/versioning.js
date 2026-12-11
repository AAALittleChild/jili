/**
 * 版本号自增：`YYYY.MM.DD-N`。
 *
 * 之前的痛点是靠手改，忘了递增就会两次发布撞同一个版本号，
 * 用户看到页脚没变，以为没更新。
 */

/**
 * @param {string} current 形如 "2026.12.11-22"
 * @param {Date} [now]
 * @returns {string}
 */
export function nextVersion(current, now = new Date()) {
  const today = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join(".");

  const match = String(current ?? "").match(/^(\d{4}\.\d{2}\.\d{2})-(\d+)$/);
  if (!match) return `${today}-1`;

  // 同一天递增序号，换一天从 1 开始
  if (match[1] === today) return `${today}-${Number(match[2]) + 1}`;
  return `${today}-1`;
}
