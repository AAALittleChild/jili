/**
 * 原生扫描的界面测试：装上 APK 后，「扫描手机」应直接读出清单。
 * 用假的 window.JiiliBridge 模拟原生，接口形状与 Java 侧一致。
 */
import assert from "node:assert/strict";

class FakeElement {
  constructor(id) {
    this.id = id;
    this.innerHTML = "";
    this.textContent = "";
    this.value = "";
    this.hidden = false;
    this.handlers = {};
  }
  addEventListener(type, fn) {
    (this.handlers[type] ??= []).push(fn);
  }
  insertAdjacentHTML(_position, html) {
    this.innerHTML += html;
  }
  getAttribute() {
    return null;
  }
  setAttribute() {}
  classList = { toggle: () => false, contains: () => false };
  click() {}
}

const elements = new Map();
const getById = (id) => {
  if (!elements.has(id)) elements.set(id, new FakeElement(id));
  return elements.get(id);
};

globalThis.document = {
  getElementById: getById,
  addEventListener() {},
  createElement: () => new FakeElement("created"),
};

const SCAN = {
  files: [
    {
      uri: "content://media/external/file/1",
      name: "发票_2025.pdf",
      path: "/storage/emulated/0/Download/发票_2025.pdf",
      sizeKB: 120,
      modifiedAt: "2025-11-01 10:00",
      mime: "application/pdf",
    },
    {
      uri: "content://media/external/file/2",
      name: "IMG_0001.jpg",
      path: "/storage/emulated/0/DCIM/Camera/IMG_0001.jpg",
      sizeKB: 2400,
      modifiedAt: "2026-01-02 09:00",
      mime: "image/jpeg",
    },
  ],
  truncated: false,
};

let permissionGranted = true;
globalThis.window = {
  JiiliBridge: {
    hasPermission: () => permissionGranted,
    scanMedia: () => JSON.stringify(SCAN),
    requestPermission: () => {
      // 模拟系统授权回调
      setTimeout(() => window.__jiiliNative?.onPermission(JSON.stringify({ granted: permissionGranted })), 0);
    },
    pickTree: () => {},
    readBase64: () => JSON.stringify({ base64: "", bytes: 0 }),
  },
};

await import("../src/ui/main.js");

let pass = 0;
const failures = [];
async function test(name, fn) {
  try {
    await fn();
    pass += 1;
    console.log(`✔ ${name}`);
  } catch (error) {
    failures.push({ name, message: error.message });
    console.log(`✘ ${name}\n    ${String(error.message).split("\n")[0]}`);
  }
}

const tick = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));

await test("有原生桥时，主按钮变成「扫描手机」", () => {
  assert.equal(getById("btn-pick").textContent, "扫描手机");
});

await test("点「扫描手机」把设备文件读成清单", async () => {
  getById("btn-pick").handlers.click[0]();
  await tick();

  const list = getById("list").innerHTML;
  assert.ok(list.includes("发票_2025.pdf"), `应列出扫描到的文件，实际 ${list.slice(0, 200)}`);
  assert.ok(list.includes("IMG_0001.jpg"));
  assert.ok(getById("source-pill").textContent.includes("手机扫描"), "来源应标明是手机扫描");
});

await test("没有权限时先申请；拒绝后如实说明", async () => {
  permissionGranted = false;
  getById("btn-pick").handlers.click[0]();
  await tick(120);

  const note = getById("note").textContent;
  assert.ok(note.includes("权限"), `应提示权限问题，实际 ${note}`);

  permissionGranted = true;
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
