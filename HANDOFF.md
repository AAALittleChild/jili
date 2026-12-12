# 迹理 · 交接状态

最后更新：2026-12-11

## 一句话进度

**功能完整、已上线。** https://aaalittlechild.github.io/jili/ ，页脚显示 `v2026.12.11-34`。
**457 条断言全绿 / 67 个套件**、32/32 模块可加载、`npm run lint` 零依赖通过；
评测：文件名基线 Recall@5 0.71 → 完整管线 1.00，并可用 `npm run snapshot` 导出可复跑快照；
性能：4000 文件约 **2.7 ms/次**（索引按数据集缓存）；正文检索已支持 **PDF**（自托管 pdf.js 懒加载）。
细节见 [当前进度.md](./当前进度.md)。

## 已完成

| 模块 | 状态 | 证据 |
|---|---|---|
| 内核（分词/规则/BM25/检索/解释） | ✅ | `node tests/core.test.js` → 22 passed |
| PDF 正文抽取（自托管 pdf.js） | ✅ | `pdfText.test.js` 8 + `ui.pdf.test.js` 2（真 pdf.js 解析现场生成的 PDF） |
| 命中词高亮 / 最近搜索 / IDF 相似度 | ✅ | `highlight_history.test.js` 6 + `idf.test.js` 3 |
| 时间轴（年份选择栏 + 12 槽位 + 开方缩放） | ✅ | `timeline.test.js` 9 + `view.test.js` 6 + `ui.timeline.test.js` 3 |
| 自定义敏感规则（优先级 / 校验 / 本地保存） | ✅ | `view.test.js` 3 + `ui.rules.test.js` 5 |
| 检索过程回放 | ✅ | `view.test.js` 2 + `ui.replay.test.js` 4 |
| 评测表（Recall@5 / MRR） | ✅ | `metrics.test.js` 4 + `npm run evaluate` → [docs/EVALUATION.md](./docs/EVALUATION.md) |
| 正文索引（本地解析 txt/docx/pptx/xlsx，仅内存） | ✅ | `textExtract.test.js` 10 + `content.test.js` 6 + `ui.content.test.js` 3 |
| 智能解析 A 层（只发查询文本） | ✅ | `aiQuery.test.js` 10 + `ui.ai.test.js` 5（含"不发文件名/路径"断言） |
| 索引持久化 + 增量更新 | ✅ | `persist.test.js` 7 + `persist.idb.test.js` 4 + `ui.restore.test.js` 4（含变异验证：禁用 restore 会失败） |
| 反事实解释 + 查询纠错 | ✅ | `assist.test.js` 12 + `ui.assist.test.js` 5（含变异验证：改坏选择器会失败） |
| 时间轴（按年/月聚合，点柱即搜） | ✅ | `timeline.test.js` 9 + `ui.timeline.test.js` 3（含变异验证） |
| 重复文件检测（大小分组 + SHA-256） | ✅ | `duplicates.test.js` 7 + `ui.duplicates.test.js` 3 + `view.test.js` 3（含变异验证：误合并会失败） |
| 键盘操作（/ ↑↓ Enter Esc） | ✅ | `keys.test.js` 5 + `ui.keys.test.js` 6（含变异验证：改坏按键分支会失败 4 条） |
| 相似文件（余弦相似度 + 共同词） | ✅ | `similar.test.js` 6 + `view.test.js` 2 + `ui.similar.test.js` 3 |
| 大目录分页（200 行 / 加载更多） | ✅ | `ui.list.test.js` 4（450 个文件：200 → 400 → 450） |
| 版本号 + Service Worker（网络优先） | ✅ | `release.test.js` 5（版本格式、SW 清单资源全部存在、网络优先顺序）+ `ui.boot.test.js` 页脚版本 |
| 「查重复」提示分场景 | ✅ | `view.test.js` 3 条 `duplicateHint`（示例数据 / 恢复的扫描 / 有内容） |
| HTML 报告 | ✅ | `view.test.js` 9（含"无外链""恶意文件名转义"） |
| 部署（GitHub Pages） | ✅ | 首页 200；模块 MIME `application/javascript`；Actions 两次 build 全绿 |
| 精确性修复 | ✅ | 等级规则不再把全部语义标签塞给文件；`简历` 不再混入「去年的发票」 |
| 验收查询（Top-3 命中） | ✅ | `node tests/acceptance.test.js` → 14/14 |
| 视图渲染 | ✅ | `node tests/view.test.js` → 9 passed |
| 界面装配（假 DOM） | ✅ | `node tests/ui.boot.test.js` → 5 passed |
| 适配器（目录选择两种路径） | ✅ | `node tests/adapter.test.js` → 7 passed |
| 模块可加载性 | ✅ | `node scripts/check.js` → 10/10 |
| git 基线 | ✅ | 本次改动已提交，见 `git log -1` |
| 索引缓存（数据集级） | ✅ | `bench` 14.3 → 3.4 ms/次；缓存失效有专项测试（`tests/ui.upgrade.test.js`） |
| 本地意图识别 | ✅ | `classifyIntent` 4 类（找文件/看统计/看风险/出报告），只做提示不改排序 |
| 目录语义映射 | ✅ | Download→下载、DCIM→相册、WeChat→微信缓存，参与召回 |
| 体检结论卡 | ✅ | 事实 + 带证据的建议，**无总分**；点建议可筛出对应文件 |
| 索引可视化 | ✅ | 倒排高频词 + idf 条形图（纯 CSS） |
| 评测集快照 | ✅ | `npm run snapshot` → `docs/eval-14q-v1.snapshot.json`（含数据集与快照双指纹） |
| 零依赖 lint | ✅ | `npm run lint`：语法 + 外链 + var/eval + 绝对路径 + src 禁 .mjs |
| 边打边搜 / 筛选 / 排序 | ✅ | 160ms 防抖（跳过输入法拼字）；等级/类型/位置筛选与排序均属视图层，不改检索打分 |
| 画像 / 对比 / CSV | ✅ | 空态给文件集画像；两文件对比只折算已有分项；CSV 带 BOM |
| 正文抽取 Worker | ✅ | txt/ooxml/doc 走 Worker，PDF 仍主线程（pdf.js 需 DOM）；Worker 失败自动回退 |
| N1 词表持久化 | ✅ | `jiili-index` 只存词 + 元数据；重启读回即可搜；失效/孤儿丢弃；「清空索引」可验证隐私承诺 |
| 主题开关 | ✅ | 右上角固定日月图标；跟随系统时图标同步；层级低于菜单遮罩 |
| 扫描诊断 | ✅ | 顶层目录计数 + 截断状态 + 跳过明细；坏条目不再中断扫描 |
| 面板模式 | ✅ | 打开「怎么用/规则/智能解析」时隐藏扫描结果区，关掉即恢复（不互斥，全关才恢复） |
| 浅色主题 / 窄屏 | ✅ | 页脚可切换（记忆在本机）；≤700px 选中文件自动滚到证据 |

## 踩过的坑

- **Pages 对 `.mjs` 返回 `application/octet-stream`** → 白屏。已全部改成 `.js`，别改回去。
- **Pages 的 JS 缓存是 `max-age=600`** → 部署成功后普通刷新仍看到旧代码。验收要用
  InPrivate 窗口或 DevTools 勾 Disable cache，否则会误判成"部署失败"。

## 下一步

1. 手机验证 PWA：同一地址「添加到主屏幕」，确认全屏与单列布局（含新加的浅色主题）
2. 视觉打磨：超长文件名省略、空状态文案、浅色下各等级徽章的对比度实测
3. 版本号机制（可选）：给 import 加 `?v=`，彻底避免缓存导致的旧代码
4. Android：`src/ui/adapters.android.js` 用 SAF 返回同样形状的清单，内核一行不动
5. Web Worker 跑 BM25（路线图 #13）：索引已缓存，这步只解决「大目录不卡 UI」
6. 把 `docs/eval-14q-v1.snapshot.json` 登记为账本证据工件（需人类决定）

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
