/**
 * 性能基准：模拟一个大目录，测检索耗时。
 * 用法：node scripts/bench.mjs [文件数] [查询次数]
 */
import { search } from "../src/core/search.js";

const COUNT = Number(process.argv[2] ?? 4000);
const ROUNDS = Number(process.argv[3] ?? 20);

const WORDS = ["发票", "合同", "工资", "流水", "照片", "会议", "录音", "周报", "护照", "账单", "备份", "身份证"];
const EXT = ["pdf", "docx", "jpg", "mp4", "txt", "pptx", "xlsx", "zip"];
const LOCATION = ["Download", "Documents", "DCIM/相册", "Pictures", "Audio", "Video"];

function makeFiles(count) {
  const files = [];
  for (let i = 0; i < count; i += 1) {
    const word = WORDS[i % WORDS.length];
    const ext = EXT[i % EXT.length];
    const year = 2022 + (i % 5);
    const month = 1 + (i % 12);
    files.push({
      id: `/storage/emulated/0/${LOCATION[i % LOCATION.length]}/f${i}_${word}.${ext}`,
      name: `f${i}_${word}.${ext}`,
      path: `/storage/emulated/0/${LOCATION[i % LOCATION.length]}/f${i}_${word}.${ext}`,
      location: LOCATION[i % LOCATION.length],
      type: ext === "jpg" ? "image" : ext === "mp4" ? "video" : "doc",
      mime: "",
      sizeKB: 10 + (i % 500),
      modifiedAt: `${year}-${String(month).padStart(2, "0")}-15 10:00`,
    });
  }
  return files;
}

const files = makeFiles(COUNT);
const queries = ["发票", "去年的发票", "合同 2024", "大于100MB的视频", "工资流水", "会议录音"];

// 预热一次，避免把首次的解析开销算进来
search(files, queries[0]);

const start = performance.now();
for (let round = 0; round < ROUNDS; round += 1) {
  for (const query of queries) search(files, query);
}
const elapsed = performance.now() - start;

const totalQueries = ROUNDS * queries.length;
console.log(`文件数 ${COUNT} · 查询 ${totalQueries} 次`);
console.log(`总耗时 ${elapsed.toFixed(0)} ms · 平均 ${(elapsed / totalQueries).toFixed(1)} ms/次`);
