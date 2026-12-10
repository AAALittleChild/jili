# 迹理 · 交接状态

最后更新：2026-12-10

## 一句话进度

**已上线。** https://aaalittlechild.github.io/jili/ 返回 200，全部模块以 `application/javascript` 提供，
`manifest`、图标、样式均 200；52 条断言全绿。

## 已完成

| 模块 | 状态 | 证据 |
|---|---|---|
| 内核（分词/规则/BM25/检索/解释） | ✅ | `node tests/core.test.js` → 19 passed |
| 部署（GitHub Pages） | ✅ | 首页 200；`/src/ui/main.js` MIME 为 `application/javascript`；对照探针 404 |
| 验收查询（Top-3 命中） | ✅ | `node tests/acceptance.test.js` → 14/14 |
| 视图渲染 | ✅ | `node tests/view.test.js` → 7 passed |
| 界面装配（假 DOM） | ✅ | `node tests/ui.boot.test.js` → 5 passed |
| 模块可加载性 | ✅ | `node scripts/check.js` → 9/9 |
| 静态服务器 | ✅ | `http://127.0.0.1:4173` 实测 200 |
| git 基线 | ✅ | 首个提交「内核: 分词/规则/BM25/检索管线」 |

## 下一步

1. **真浏览器验收**（唯一没做的一步）：打开 `http://127.0.0.1:4173`，依次点
   加载示例 → 检索「工资流水」→ 点结果看证据 → 导出报告 → 试「选择本地目录」
2. 视觉打磨：窄屏表格、超长文件名省略、空状态文案
3. Android：`src/ui/adapters.android.js` 用 SAF 返回同样形状的文件清单，内核一行不动
4. 部署：GitHub Pages（纯静态，整目录推上去即可，无构建）

## 环境事实

- Node：`C:\Users\jimoq\.dsh\dsh-runtimes\dsh-next-primary-runtime\dependencies\node\bin\node.exe`（v24）
- 本会话沙箱**断网**：不能 `npm install`、不能装 Android SDK
- git：`C:\Tools\MinGit\cmd\git.exe`
- 沙箱可写范围仅 `D:\a test\`；桌面上的 `shuanban-ai-main` 只读

## 技术决定记录

- **放弃 React + Vite，改零依赖原生 ES 模块**：因为「跑不起来」是这个项目的头号风险。
  代价是没有 JSX 与类型检查，收益是断网可加载、任意静态托管可部署。
- **示例数据放 `src/core/sample.js`**：演示与测试共用同一份，避免两者漂移。
- **不用 `node --test`**：该环境会 EPERM，测试都是普通脚本 + 自建断言计数（用 exit code 判绿红）。

## 三条纪律（别丢）

1. 先写失败测试，再改实现；绿灯要有真实输出
2. 不做规格「非目标」里的东西（尤其：假开关、假删除、编造评测数字）
3. 借鉴的是思路，不是代码——数安伴的源码一个字都不要搬
