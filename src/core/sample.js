/**
 * 内置示例数据集 —— 网页 demo 的默认数据源，也是测试的固定语料。
 * 放在 core 里而不是 tests 里，是因为「演示」和「测试」必须讲同一件事。
 *
 * id 用 path 保证唯一：同名文件不会互相覆盖（这是数安伴踩过的坑）。
 */
import { locationLabel } from "./place.js";

const YEAR = new Date().getFullYear();

export const SAMPLE_FILES = [
  {
    id: "/storage/emulated/0/DCIM/Camera/身份证_正面.jpg",
    name: "身份证_正面.jpg",
    path: "/storage/emulated/0/DCIM/Camera/身份证_正面.jpg",
    location: "DCIM/相册",
    type: "image",
    mime: "image/jpeg",
    sizeKB: 2480,
    modifiedAt: `${YEAR}-07-12 09:14`,
  },
  {
    id: "/storage/emulated/0/Pictures/护照_信息页.jpg",
    name: "护照_信息页.jpg",
    path: "/storage/emulated/0/Pictures/护照_信息页.jpg",
    location: "Pictures",
    type: "image",
    mime: "image/jpeg",
    sizeKB: 3100,
    modifiedAt: `${YEAR - 1}-11-03 15:40`,
  },
  {
    id: "/storage/emulated/0/Download/工商银行_工资流水.pdf",
    name: "工商银行_工资流水.pdf",
    path: "/storage/emulated/0/Download/工商银行_工资流水.pdf",
    location: "Download",
    type: "pdf",
    mime: "application/pdf",
    sizeKB: 5120,
    modifiedAt: `${YEAR}-03-02 10:20`,
  },
  {
    id: "/storage/emulated/0/Documents/购房合同_2024版.pdf",
    name: "购房合同_2024版.pdf",
    path: "/storage/emulated/0/Documents/购房合同_2024版.pdf",
    location: "Documents",
    type: "pdf",
    mime: "application/pdf",
    sizeKB: 8700,
    modifiedAt: `${YEAR - 1}-05-19 11:20`,
  },
  {
    id: "/storage/emulated/0/Download/微信聊天记录备份.db",
    name: "微信聊天记录备份.db",
    path: "/storage/emulated/0/Download/微信聊天记录备份.db",
    location: "Download",
    type: "archive",
    mime: "application/octet-stream",
    sizeKB: 25600,
    modifiedAt: `${YEAR - 1}-12-08 08:00`,
  },
  {
    id: `/storage/emulated/0/Download/发票_上海酒店_${YEAR}-06.pdf`,
    name: `发票_上海酒店_${YEAR}-06.pdf`,
    path: `/storage/emulated/0/Download/发票_上海酒店_${YEAR}-06.pdf`,
    location: "Download",
    type: "pdf",
    mime: "application/pdf",
    sizeKB: 720,
    modifiedAt: `${YEAR}-06-28 09:50`,
  },
  {
    id: `/storage/emulated/0/Download/发票_北京出差_${YEAR - 1}-11.pdf`,
    name: `发票_北京出差_${YEAR - 1}-11.pdf`,
    path: `/storage/emulated/0/Download/发票_北京出差_${YEAR - 1}-11.pdf`,
    location: "Download",
    type: "pdf",
    mime: "application/pdf",
    sizeKB: 640,
    modifiedAt: `${YEAR - 1}-11-22 18:05`,
  },
  {
    id: "/storage/emulated/0/Documents/项目周报_W27.pdf",
    name: "项目周报_W27.pdf",
    path: "/storage/emulated/0/Documents/项目周报_W27.pdf",
    location: "Documents",
    type: "pdf",
    mime: "application/pdf",
    sizeKB: 1540,
    modifiedAt: `${YEAR}-07-04 17:30`,
  },
  {
    id: "/storage/emulated/0/DCIM/Screenshots/验证码截图_0628.png",
    name: "验证码截图_0628.png",
    path: "/storage/emulated/0/DCIM/Screenshots/验证码截图_0628.png",
    location: "DCIM/截图",
    type: "image",
    mime: "image/png",
    sizeKB: 460,
    modifiedAt: `${YEAR}-06-28 13:00`,
  },
  {
    id: "/storage/emulated/0/Documents/指纹_录入数据.dat",
    name: "指纹_录入数据.dat",
    path: "/storage/emulated/0/Documents/指纹_录入数据.dat",
    location: "Documents",
    type: "archive",
    mime: "application/octet-stream",
    sizeKB: 512,
    modifiedAt: `${YEAR - 2}-09-14 11:05`,
  },
  {
    id: "/storage/emulated/0/Music/录音_会议纪要.m4a",
    name: "录音_会议纪要.m4a",
    path: "/storage/emulated/0/Music/录音_会议纪要.m4a",
    location: "Audio",
    type: "audio",
    mime: "audio/mp4",
    sizeKB: 6400,
    modifiedAt: `${YEAR}-07-02 15:40`,
  },
  {
    id: "/storage/emulated/0/Movies/演示视频_产品原型.mp4",
    name: "演示视频_产品原型.mp4",
    path: "/storage/emulated/0/Movies/演示视频_产品原型.mp4",
    location: "Video",
    type: "video",
    mime: "video/mp4",
    sizeKB: 184320,
    modifiedAt: `${YEAR}-02-11 20:15`,
  },
  {
    id: "/storage/emulated/0/Download/简历_2025版.docx",
    name: "简历_2025版.docx",
    path: "/storage/emulated/0/Download/简历_2025版.docx",
    location: "Download",
    type: "doc",
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    sizeKB: 320,
    modifiedAt: `${YEAR - 1}-10-30 21:44`,
  },
  {
    id: "/storage/emulated/0/Documents/公司保密协议.pdf",
    name: "公司保密协议.pdf",
    path: "/storage/emulated/0/Documents/公司保密协议.pdf",
    location: "Documents",
    type: "pdf",
    mime: "application/pdf",
    sizeKB: 980,
    modifiedAt: `${YEAR}-01-08 09:00`,
  },
].map((file) => ({ ...file, locationLabel: locationLabel(file.location) }));

/** 按文件名取示例文件，便于测试断言 */
export function byName(name) {
  return SAMPLE_FILES.find((f) => f.name === name);
}
