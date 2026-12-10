# 迹理 · 交接状态（2026-12-08 暂停）

## 现在是什么状态

**内核处于红灯状态**——这是刻意的，不是坏了。
测试已写好并跑出红灯（3 通过 / 16 失败 / exit 1），实现填了一半：

| 文件 | 状态 |
|---|---|
| `tests/core.test.mjs` | ✅ 完成（19 条断言） |
| `tests/fixtures.mjs` | ✅ 完成（14 个示例文件） |
| `src/core/text.mjs` | ✅ 完成（归一化 / 分词 / 同义扩展 / 查询解析） |
| `src/core/rules.mjs` | ✅ 完成（分级 / 类型映射） |
| `src/core/bm25.mjs` | ✅ 完成 |
| `src/core/search.mjs` | ❌ **还没写**（检索管线与逐条解释） |
| `src/core/index.mjs` | ⚠️ 还是空壳桶文件，未接上真实模块 |
| UI / 页面 | ❌ 未开始 |

## 醒来后的第一件事

```powershell
cd "D:\a test\jiili"
node "C:\Users\jimoq\.dsh\dsh-runtimes\dsh-next-primary-runtime\dependencies\node\bin\node.exe" tests/core.test.mjs
```

应该看到红灯（这是当前预期）。然后按顺序：

1. 写 `src/core/search.mjs`（管线：年限定 → 类型限定 → BM25 → 规则加权 → 融合 → reason）
2. 把 `src/core/index.mjs` 改成真正的 barrel，从四个模块 re-export
3. 重跑测试 → 应全绿（绿灯证据要留输出）
4. `git init` + 首次提交（当前仓库还没有 git）
5. 再做 UI：示例数据 → 列表分级 → 详情证据 → 检索框 → 报告导出

## 环境事实（省得重查）

- Node：`C:\Users\jimoq\.dsh\dsh-runtimes\dsh-next-primary-runtime\dependencies\node\bin\node.exe`（v24）
- **本会话沙箱断网**：`npm install` / `vite` / `tsc` 都装不上，UI 构建需用户在自己终端跑
- 无 Android SDK、JDK 只有 11（AGP 8.2 要 17）、无 `~/.gradle` → APK 阶段要先装 Android Studio
- 沙箱只能写 `D:\a test\` 下，桌面上的 `shuanban-ai-main` 只读

## 三条纪律（别丢）

1. 先写失败测试，再改实现；绿灯要有真实输出
2. 不做规格「非目标」里的东西（尤其：假开关、假删除、编造评测数字）
3. 借鉴的是思路，不是代码——数安伴的源码一个字都不要搬
