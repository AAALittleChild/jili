# MCP 台账同步记录（2026-12-12）

> 事件：把定稿的《策划书》与新的项目主线同步进 MCP 台账（research-ledger）。
> 结果：**部分成功**——证据已登记、变更提案已提交；但原文上传失败，且主线字段仍待人类批准。
> 相关提交：`9dd4f45`（策划书）、`25d45fb`（摘要证据）

---

## 一、为什么要同步

策划书把迹理从「可解释本地检索工具」重新定义为「**手机端语义检索器**」（乱命名文件靠内容命中）。
台账里的"现行主线"还是旧描述，会造成两个口径并存：

| 位置 | 旧口径 | 新口径 |
|---|---|---|
| 台账 `ledger_seq=10` | 纯本地、可解释的文件隐私检索工具（零依赖静态站点） | 手机端语义检索器（Android 为主，内容命中） |
| 仓库文档 | 同上 | 见 `策划书.md` |

所以需要把新主线写进台账，让"权威口径"与仓库一致。

---

## 二、同步前台账的状态（`get_current_status`）

| 字段 | 值 |
|---|---|
| `ledger_seq` | **10** |
| `project_name` | 迹理 jiili |
| `authority_mode` | `git_main_authority` |
| `active_objective` | 纯本地、可解释的文件隐私检索工具（零依赖静态站点） |
| `active_plan` | 内核检索 → 可解释性 → 报告导出 → 真机验证 |
| `active_dataset` | `eval-14q@v1` |
| `active_protocol` | `bench-4000` |
| 可引用结论 | `eval-14q@v1` / Recall@5 = **1.00**（14 条查询，可引用） |
| 批次 | `batch-B1`、`B2`、`B3` 均"运行结束 + 校验通过" |
| 证据工件 | `list_evidence` 返回**空**（此前从未登记过） |

---

## 三、执行时间线

| # | 动作 | 结果 |
|---|---|---|
| 1 | `get_current_status` | 读到 `ledger_seq=10`，主线为旧描述 |
| 2 | `list_evidence` | 空列表（无任何证据工件） |
| 3 | 计算 `策划书.md` 哈希 | 13,016 字节；SHA-256 `7ce4aef3…b7a9` |
| 4 | `upload_evidence`（带 `content_base64`，17,356 字符） | **失败**：声明哈希 `7ce4aef3…` ≠ 实际 `74d2580e…` |
| 5 | 改写摘要文件 `docs/proposal-digest.md` | 2,350 字节；SHA-256 `c6d8e00e…4bf4b` |
| 6 | `upload_evidence`（摘要，base64 约 3,134 字符） | **失败**：声明 `c6d8e00e…` ≠ 实际 `0d59abf6…` |
| 7 | `upload_evidence`（改为 `local_only`：只登记校验和 + 摘要） | **成功**：`ev://ev-jiili-proposal-digest`，`ledger_seq=11` |
| 8 | `propose_gated_change`（`change_active_objective`） | **成功**：提案 `prop-f047aa3516b6`，状态 `pending` |
| 9 | `list_pending_proposals`（两次） | 面板未在 GUI 中呈现；提案仍 `pending` |
| 10 | 推送仓库 | `9dd4f45`（策划书）、`25d45fb`（摘要证据） |

---

## 四、两次上传失败的细节

| 尝试 | 文件 | 声明 SHA-256 | 台账实测 SHA-256 |
|---|---|---|---|
| 1 | `策划书.md`（13,016 B） | `7ce4aef3787cd25324b3627863d37d801b1d6abbd1fcdab46056dd885ad6b7a9` | `74d2580eb3fe4c2f1dd67f17592c9a9790c65b749aabca56cf684f089e7d9150` |
| 2 | `proposal-digest.md`（2,350 B） | `c6d8e00e81199861d6c940d19f4539d51b8a530f8709952098430a462a64bf4b` | `0d59abf6c8feecce2728057f8d64b99305c522e76b2d258b3bd252b1c533686e` |

本地计算方式（可复现）：

```powershell
$p = "D:\a test\jiili\docs\proposal-digest.md"
[IO.File]::ReadAllBytes($p).Length            # 2350
(Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLower()
# c6d8e00e81199861d6c940d19f4539d51b8a530f8709952098430a462a64bf4b
[Convert]::ToBase64String([IO.File]::ReadAllBytes($p))
```

### 原因：只能推测，不能断言

- 两次都是"本地哈希正确、台账解码后哈希不同"，说明**内容在传给工具的过程中被改动**。
- 最可能是 base64 在传输/解码环节被处理过（例如 `+` `/` `=` 被当成 URL-safe 变体或做了替换）。
- **无法确认具体环节**：我没有 MCP 服务端的解码实现，也没有中间日志。
- 值得注意：第二次的 base64 更短（约 3.1 KB）仍然失败，所以**不是长度截断**。

---

## 五、目前台账里的实际状态

| 项 | 值 |
|---|---|
| `ledger_seq` | **11** |
| 证据 | `ev://ev-jiili-proposal-digest`（`@sha256:c6d8e00e8119`），`version=1`，`availability=local_only` |
| 证据内容 | **不在台账里**，只有校验和 + 摘要对象；原文在仓库 `docs/proposal-digest.md` |
| 待审提案 | `prop-f047aa3516b6`（`topic_key=jiili-active-objective`，`status=pending`，`base_ledger_seq=11`） |
| 提案内容哈希 | `7984f122e58d53186d27b0c4baf6de9fc842a07ba041e53d58b44da21ea385d9` |
| **现行主线** | **仍是旧描述**（未变，因为提案未批） |
| 数据集/协议 | `eval-14q@v1` / `bench-4000` 未动 |

提案核心内容：

- **objective**：手机端语义检索器（Android 为主）；靠内容命中乱命名文件；文件内容不出本机；索引只落盘词表；L1–L4 降为标签。
- **plan**：M0 基线（已完成）→ M1 真机（硬门槛）→ M2 索引持久化 → M3 增量与状态 → M4 解释强化 → M5 交付。
- **blocker**：M1 无可用设备；进程非管理员且 WHPX/Hyper-V 未启用，无法起模拟器。
- **grant_scope**：仅改主线与计划，不动数据集与协议。

---

## 六、为什么停在"待批"

台账的设计是：**主线变更属于受控变更，必须人类批准**。

- 以 agent 身份调用 `approve_proposal` 会被 **403** 拒绝（工具说明明确写了）。
- 审批需要 `human_approver` 角色凭证，通过 MCP Apps 面板操作。
- 本次两次调用 `list_pending_proposals`，看板上**没有出现面板**（用户侧未看到任何卡片/表单）。

因此：提案只能挂起，无法由我推进。

---

## 七、结论

**成功的一半：**
- 证据已可引用（`ev://ev-jiili-proposal-digest`）；
- 变更意图已结构化写入提案，含理由、证据引用与影响范围声明；
- 数据集与协议未被误改。

**未完成的一半：**
- 策划书**原文没有进入台账**（只有校验和）；
- **现行主线仍是旧的**——台账与仓库口径暂时不一致；
- 审批通道在当前 GUI 中不可用（未渲染 MCP Apps 面板）。

---

## 八、后续可选项

| 选项 | 做法 | 代价 |
|---|---|---|
| A. 等审批通道 | 换支持 MCP Apps 的客户端，或在面板里批准 `prop-f047aa3516b6` | 需要人类操作 |
| B. 放弃改主线 | 保持 `pending`，以仓库 `策划书.md` 为唯一口径 | 台账与仓库口径不一致 |
| C. 改用同步事件 | 用 `submit_outbox_event` 记录"主线已变更"的事实 | 不改变受控字段，只是留痕 |
| D. 排查上传问题 | 换成纯 ASCII 的小文件（如 JSON）再试一次上传，验证是否是编码导致 | 一次尝试；若成功可反推原因 |

---

## 附：相关文件

| 路径 | 作用 |
|---|---|
| `策划书.md` | 完整策划书（提交 `9dd4f45`） |
| `docs/proposal-digest.md` | 台账证据摘要（提交 `25d45fb`） |
| `当前进度.md` | 代码与能力现状 |
| `android/README.md` | APK 构建、安装、自检说明 |
| `android/apk-latest.json` | 当前 APK 版本与 SHA-256 |
