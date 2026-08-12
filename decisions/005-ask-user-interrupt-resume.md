# 005-ask-user-interrupt-resume

- 状态：Accepted
- 日期：2026-08-12
- 关联：移除 [002-semi-agui-chat-wrapper](./002-semi-agui-chat-wrapper.md) §范围「不覆盖」中的「Human-in-the-Loop 中断交互」；细化 [003-real-backend-contract-adaptation](./003-real-backend-contract-adaptation.md) 的 `Conversation.status` 消费策略

## 背景与问题

ADR-002 §范围把「Human-in-the-Loop 中断交互（`Interrupt` / `resume`）」列为 v1 不覆盖项。真实使用中触发 `ask_user` 工具时暴露出阻塞性 BUG：

1. **第二次发消息无响应（静默失败）**：后端执行 `ask_user` 后以 `RUN_FINISHED { outcome.type: 'interrupt' }` 收尾，`@ag-ui/client` 自动将 `interrupts` 存入 `agent.pendingInterrupts`。此后任何 `runAgent` 调用，client 在 `onInitialize` 阶段校验到 `pendingInterrupts` 未被 `resume` 覆盖，**直接抛 `AGUIError: Thread has N pending interrupt(s) not addressed by resume`**——连 HTTP 请求都不会发出，用户侧表现为「发消息没反应」。
2. **错误被静默吞掉**：`FAiChat` 的 `sendMessage` catch 块调了 `onError?.(error)`，但 `pages/chat` 未传 `onError`，错误调了个寂寞，用户无任何感知。
3. **无中断态 UI**：既没有 `ask_user` 问答卡片，也没有按 `Conversation.status` 锁定输入框，用户能在 `waiting` 态继续敲消息（然后被 client 拒绝）。

后端已提供完整契约（`frontend-integration-guide.md`）：
- `Conversation.status` 枚举含 `active / running / completed / budget_exhausted / waiting / failed / stopped / error`，其中 `running` 和 `waiting` 均需前端锁定输入框（后端会 422 拦截）。
- `RUN_FINISHED.outcome.interrupts[].metadata` 已透传 `ask_user` 的完整工具参数（`question` / `type` / `options`），是权威终态数据。
- `resume` 走 `RunAgentInput.resume: ResumeEntry[]`，`payload` 格式按提问类型为 `string`（text/single_select）或 `string[]`（multi_select）。

待决策：ask_user 卡片的数据源选哪个、如何 resume、如何用会话状态锁定输入框、如何让错误不再静默。

## 决策

### 1. 统一数据模型 `AskUserMessage`——两通道映射、卡片纯 result 驱动

ask_user 问答卡片的数据统一为 `AskUserMessage`（chats 列表中的一种特殊消息），由两个通道各自映射产生：

**通道一：历史消息（`GET /message/list` → `adaptMessages`）**

现有 batch 聚合完成后，将 `tool_use{name='ask_user'}` 标记/制作为 `AskUserMessage`。`result` 字段：聚合时跨 batch 匹配到了配对的 `tool_result`（用户答案）就带，没匹配到就不带。卡片可交互性完全由此决定（见 §5），本层不关心。

**通道二：运行时流式事件（`RUN_FINISHED{interrupt}` → `TOOL_CALL_RESULT`）**

`RUN_FINISHED` 且 `outcome.type === 'interrupt'` 时，将 `interrupts[]` 直接映射为 `AskUserMessage`（不带 `result`）。随后后端继续执行时会发 `TOOL_CALL_RESULT` 事件，将 result 更新进该 `AskUserMessage`——卡片自动响应渲染。

> 不拼接 `TOOL_CALL_ARGS` delta 来渲染卡片：通道二靠 `interrupts[].metadata`（权威终态），通道一靠 `tool_use.input`，两者数据一致且完整。
>
> `interrupt.id`（= `tool_use_id` = `call_id`）贯穿「工具调用 → 中断事件 → resume 请求」全链路，`resume[].interruptId` 必须回填此值。

### 2. resume 机制：构造 `ResumeEntry[]` 带 `resume` 参数重发 `POST /chat`

用户在问答卡片提交后，`FAiChat` 构造 `ResumeEntry[]` 经 `agent.runAgent({ resume })` 发送：
- `resolved`：`payload` = 用户输入/选择值（`string` 或 `string[]`，按 `metadata.type`）
- `cancelled`：无 `payload`（用户放弃回答）

`runParameters.resume` 由组件内部状态机在 resume 场景下自动注入，不经 pages `runParameters` prop（该 prop 仍只承载 `tools/context/forwardedProps`）。

### 3. 会话状态机扩展：`Conversation.status` 驱动输入框锁定 + 运行态新增 `waiting`

- `AgUiChatRunState` 扩展为 `'idle' | 'running' | 'waiting' | 'error' | 'cancelled'`。`RUN_FINISHED` 且 `outcome.type === 'interrupt'` 时进入 `waiting`（而非 `idle`）。
- 输入框锁定条件从 `generating` 扩展为 `generating || runState === 'waiting'`（`waiting` 态输入框禁用，答案只能经问答卡片提交）。
- pages 在挂载 / 会话切换时读取 `Conversation.status`：`running` / `waiting` 态锁定输入框；`waiting` 态还需恢复中断卡片（刷新场景，见负面后果）。

### 4. 错误可见性：补 `onError` → Toast

`pages/chat` 传入 `onError`，用 Semi `Toast.error` 把 `AGUIError` / run 失败错误弹出，不再静默。后续任何 run 失败用户都能看到。

### 5. ask_user 卡片由 `result` + 会话状态驱动

`AskUserCard` 的 UI 状态由 **`result` 有无 + `conversation.status`** 决定：
- **可交互**：`!hasResult && conversation.status !== 'running'` → 渲染输入控件（按 `type`：`text` → TextArea / `single_select` → RadioGroup / `multi_select` → CheckboxGroup）+ 提交按钮，用户可填写并提交。
- **disabled**：`hasResult || conversation.status === 'running'` → 所有输入控件 + 提交按钮置灰。`hasResult` 时并展示 `result` 内容。

卡片不关心数据从哪个通道来。`result` 的有无是天然而然的（通道一聚合带就有，通道二初始没有、`TOOL_CALL_RESULT` 事件回填后有）。`conversation.status` 由 pages 经 props 传入（`running` = agent 执行中，后端会 422 拒绝提交）。

提交回调（`onSubmit`）由 `FAiChat` 注入：内部检查 `runState==='waiting'` 时走 resume（构造 `ResumeEntry`）；其他态的提交为无效操作（不发生，因为卡片已 disabled）。

### 备选方案对比

| 方案 | 优点 | 缺点 | 是否采纳 |
|------|------|------|----------|
| **A. 统一 AskUserMessage，两通道映射，卡片纯 result 驱动** | 模型极简；卡片不关心数据源；result 有无天然决定状态；不拼 delta | 通道二卡片在 RUN_FINISHED 后才出现（无骨架过渡） | ✅ |
| B. 拼接 TOOL_CALL_ARGS delta 实时渲染卡片 | 边流式边展示，有骨架→参数填充过渡 | delta 分片边界不固定，解析易失败；与终态 metadata 数据源重复；网络抖动导致拼接残缺 | ❌ |
| C. 用 GET /conversation/{id} 轮询 status 驱动中断态 | 刷新后可恢复 | 额外请求与延迟；SSE 已有 RUN_FINISHED 终态；interrupts 明细仍需事件提供 | ❌（仅刷新恢复场景辅用） |
| D. pendingInterrupts 报错时前端清空数组绕过校验 | 快速「解锁」 | 丢失中断语义，后端仍处 waiting，resume 链路断裂 | ❌ |

## 理由

1. **RUN_FINISHED 是后端确认的权威终态**：`metadata` 由后端透传 `TOOL_CALL_ARGS` 的完整拼接结果，前端无需重复拼接逻辑；集成指南 §六.1 明确建议「不需要拼接 delta 的简化方案」。
2. **避免 delta 解析的脆弱性**：`TOOL_CALL_ARGS.delta` 分片边界不固定（取决于 LLM 输出流），逐片拼接后 `JSON.parse` 在网络抖动 / 乱序时易失败；终态事件一次性到达，健壮性更高。
3. **统一模型极简**：`AskUserMessage` 抽象使两通道数据同构，卡片只看 `result` 有无——不关心数据源、不关心 runState，逻辑集中且可测试。
4. **resume 走 ag-ui 原生字段**：`RunAgentParameters.resume` 是 client 标准字段，client 的 `pendingInterrupts` 准入校验在 `resume[].interruptId` 覆盖所有 pending id 后自动通过，无需 hack client 内部状态。
5. **会话状态机对齐后端契约**：后端已用 `Conversation.status` 表达 `waiting` / `running`，前端复用此信号锁定输入框，避免用户在不可发送的态下徒劳输入（后端会 422）。
6. **错误必须可见**：静默吞错是本次 BUG 难以排查的直接原因，补 `onError` → Toast 是最小成本的可靠性提升。

## 正面后果

- 解决「第二次发消息无响应」BUG：`waiting` 态经问答卡片 resume，`pendingInterrupts` 正确清空，后续 run 畅通。
- 支持人机协同交互：`ask_user` 的 text / single_select / multi_select 三类提问均有对应 UI。
- 错误不再静默：任何 run 失败经 Toast 可见，调试与用户体验双赢。
- `Conversation.status` 状态机落地，为后续 `budget_exhausted` / `failed` 等态的 UI 处理打基础。

## 负面后果与缓解

- **刷新页面后中断态恢复**：→ 缓解：刷新后 `RUN_FINISHED` 事件丢失，但通道一（`GET /message/list`）的历史消息含 ask_user 的 `tool_use` block，经 `adaptMessages` 映射为 `AskUserMessage`（无配对 `tool_result` = 无 result = 可交互）；pages 读 `Conversation.status==='waiting'` 确认中断态。已回答的有配对 `tool_result` = 有 result = disabled。刷新恢复依赖历史消息的自然渲染，不需独立接口。
- **卡片在 RUN_FINISHED 后才出现（通道二）**：→ 缓解：`TOOL_CALL_*` 事件仍按普通工具调用渲染（显示工具名），用户能看到「AI 正在调用 ask_user」；RUN_FINISHED 到达后 `AskUserMessage` 追加、卡片出现，体验可接受。
- **resume 仅支持单 interrupt（本批）**：→ 缓解：集成指南场景均为单 interrupt；多 interrupt 并发留待后续。
- **AgUiChatRunState 扩展破坏既有类型消费者**：→ 缓解：新增 `'waiting'` 为纯增量，既有 `'idle'|'running'|'error'|'cancelled'` 消费者无需改动；`onRunStateChange` 类型宽化向后兼容。

## 修订记录

| 日期 | 变更摘要 |
|------|----------|
| 2026-08-12 | 初次建档：ask_user 中断交互与 resume 机制落地——RUN_FINISHED.outcome.interrupts 为数据源、ResumeEntry 走 runAgent resume 参数、Conversation.status 驱动输入框锁定、补 onError Toast；移除 ADR-002「不覆盖」中的 Human-in-the-Loop 项 |
| 2026-08-12 | 修订 §1/§5：数据源从「RUN_FINISHED 单路径」修正为「双路径」（运行时中断事件 + 历史消息 tool_use），统一为 custom_tool_call ContentItem；渲染注入点从「不经 renderers.toolCall」修正为「经 renderers.toolCall 按 name 分流」；补充卡片三态（submitted disabled / pending 可交互 / 流式中过渡）；tool_result 改为跨 batch 匹配 |
| 2026-08-12 | 修订 §1/§5（重构）：引入统一 `AskUserMessage` 数据模型替代「双路径 custom_tool_call」描述；两通道（历史消息 adaptMessages / 运行时 RUN_FINISHED+TOOL_CALL_RESULT）均映射为该类型；卡片状态从「三态」简化为「纯 result 驱动两态」（无 result = 可交互 / 有 result = disabled），卡片不关心数据源与 runState；result 回填机制明确（通道二后续 TOOL_CALL_RESULT 事件） |
| 2026-08-12 | 修订 §5：卡片 disable 条件从「纯 result 驱动」补充为 `hasResult \|\| conversation.status === 'running'`（running 态 agent 执行中后端会 422 拒绝提交）；可交互条件为 `!hasResult && conversation.status !== 'running'`；`conversation.status` 由 pages 经 props 传入 |
