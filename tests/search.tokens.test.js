/**
 * 「原文」与「预分词词表」两条检索入口必须等价。
 *
 * 持久化后只存词（不存原文）。如果两条入口不等价，
 * 就等于"重开 App 搜出来的东西和刚才不一样"——这种不一致最难被发现。
 */
import assert from "node:assert/strict";
import { search, tokenize } from "../src/core/index.js";
import { MESSY_FILES, messyContents, messyCases } from "../src/core/evalsetMessy.js";

const CONTENTS = messyContents();
const TOKENS = new Map([...CONTENTS].map(([id, text]) => [id, tokenize(text)]));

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

test("同样的问题，两条入口给出同样的名次", () => {
  for (const { query } of messyCases()) {
    const byText = search(MESSY_FILES, query, { contents: CONTENTS }).results.map((entry) => entry.file.name);
    const byTokens = search(MESSY_FILES, query, { contentTokens: TOKENS }).results.map((entry) => entry.file.name);
    assert.deepEqual(byTokens, byText, `「${query}」两条入口结果不一致`);
  }
});

test("只给词表时仍能命中，且命中词一致", () => {
  for (const { query } of messyCases()) {
    const entry = search(MESSY_FILES, query, { contentTokens: TOKENS }).results[0];
    assert.ok(entry, `「${query}」无结果`);
    assert.ok(entry.matchedTokens.length > 0, `「${query}」没有命中词`);
  }
});

test("两条都给时以原文为准，不会双重计分", () => {
  const a = search(MESSY_FILES, "身份证", { contents: CONTENTS });
  const b = search(MESSY_FILES, "身份证", { contents: CONTENTS, contentTokens: TOKENS });
  assert.deepEqual(
    b.results.map((entry) => [entry.file.name, entry.score.toFixed(3)]),
    a.results.map((entry) => [entry.file.name, entry.score.toFixed(3)]),
  );
});

test("重启场景：正文为空、只有词表，仍然能命中", () => {
  const empty = new Map();
  for (const { query, expect } of messyCases()) {
    const result = search(MESSY_FILES, query, { contents: empty, contentTokens: TOKENS });
    assert.equal(result.results[0]?.file?.name, expect, `「${query}」没能在只有词表时命中`);
  }
});

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length > 0) process.exit(1);
