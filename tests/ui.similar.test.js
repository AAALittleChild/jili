/**
 * 相似文件的界面测试：点文件 → 右侧出现相似项 → 点相似项能切换过去。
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
  click() {}
}

const elements = new Map();
const getById = (id) => {
  if (!elements.has(id)) elements.set(id, new FakeElement(id));
  return elements.get(id);
};

const documentHandlers = {};
globalThis.document = {
  getElementById: getById,
  addEventListener(type, fn) {
    (documentHandlers[type] ??= []).push(fn);
  },
  createElement: () => new FakeElement("created"),
};
globalThis.window = globalThis.window ?? {};

const click = (map) => {
  for (const handler of documentHandlers.click ?? []) {
    handler({
      target: {
        closest(selector) {
          const value = map[selector];
          return value === undefined ? null : { getAttribute: () => value };
        },
      },
    });
  }
};

await import("../src/ui/main.js");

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

const ID_CARD = "/storage/emulated/0/DCIM/Camera/身份证_正面.jpg";
const PASSPORT = "/storage/emulated/0/Pictures/护照_信息页.jpg";

test("点开一个文件，右侧出现相似文件并说明共同词", () => {
  click({ "[data-id]": ID_CARD });
  const evidence = getById("evidence").innerHTML;

  assert.ok(evidence.includes("相似文件"), `应出现相似文件区块，实际 ${evidence.slice(0, 160)}`);
  assert.ok(evidence.includes("护照_信息页.jpg"), "护照应与身份证相似");
  assert.ok(
    evidence.includes("共同词：") || evidence.includes("仅类型或位置相同"),
    `应说明相似的原因，实际 ${evidence.slice(-200)}`,
  );
});

test("点相似项可以切换过去", () => {
  click({ "[data-id]": PASSPORT });
  const evidence = getById("evidence").innerHTML;

  assert.ok(evidence.includes("护照_信息页.jpg"), "证据面板应切到护照");
  assert.ok(evidence.includes("敏感等级"), "应显示护照的判定依据");
});

test("没有相似文件时不渲染空区块", () => {
  const MOVIE = "/storage/emulated/0/Movies/演示视频_产品原型.mp4";
  click({ "[data-id]": MOVIE });
  const evidence = getById("evidence").innerHTML;
  assert.ok(evidence.includes("判定证据"), "仍应有判定证据");
  assert.ok(!evidence.includes("相似文件"), "不该出现空的相似区块");
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
