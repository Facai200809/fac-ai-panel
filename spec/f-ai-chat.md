# f-ai-chat 封装组件行为契约

> 本契约描述 `components/f-ai-chat/`（Semi-UI × ag-ui 协议深度封装组件）对外暴露的确定性行为。
> 决策依据见 [decisions/002-semi-agui-chat-wrapper.md](../decisions/002-semi-agui-chat-wrapper.md)、[decisions/006-chat-transport-split.md](../decisions/006-chat-transport-split.md)、[decisions/014-chat-conversation-state-unify.md](../decisions/014-chat-conversation-state-unify.md)（ADR-014：会话身份三态合一，受控 `conversationId` + agent `attach`，替代 `key` 重挂载）。
> 关联：细化 [decisions/001-chat-page-ai-components.md](../decisions/001-chat-page-ai-components.md) 决策#4 的流式落点；中断交互由 [decisions/005-ask-user-interrupt-resume.md](../decisions/005-ask-user-interrupt-resume.md) 落地；传输由两段式（GET SSE 通道 + POST 发送）承接，agent 表面自建（[ADR-006](../decisions/006-chat-transport-split.md)）。
> 版本基线：`@douyinfe/semi-ui@^2.102.0`；`@ag-ui/client` 与 `@ag-ui/core` 均已移除（ADR-006 决策 3 + §2 修订：类型自建，自 `schemas/agent`）。

## 模块职责

- **`components/f-ai-chat/`**：把 Semi Ai 组件（`AIChatDialogue` / `AIChatInput`）与 ag-ui 协议桥接的通用、配置驱动的开箱即用对话组件。

  - `index.tsx`：`FAiChat` 主组件，对外唯一入口。

  - `use-ag-ui-chat.ts`：内部 hook，消费 `AgentSubscriber`（自 `schemas/agent`）维护消息 / 生成状态，落地防御式增量模型与终态刷新。

  - `ag-ui-adapter.ts`：内部纯函数，ag-ui 事件 → Semi `Message` / `ContentItem`（文本 / 思考 / 工具内容项均携带 `messageId` / `toolCallId` 供查找；思考内容项按轮次**独立成项**，不聚合、不标注 `count`）。

  - `types.ts`：组件 props / 配置类型（仅依赖 `@/schemas` 与 Semi 类型，agent 表面来自 `schemas/agent`）。

  - `input-configure-area.tsx`：输入框配置区（`AIChatInput.renderConfigureArea` 渲染入口）：选模型 / 选 MCP / 选技能 / 选 Agent 四个控件。模型控件已接入后端 `/models` 精简列表（ADR-011 §5，选项经 `FAiChatProps.modelOptions` 注入）；agent 控件已接入后端 `/agent/list` 已启用列表（ADR-032，选项经 `FAiChatProps.agentOptions` 注入）；MCP / 技能 仍为占位（静态数据，非本期范围）。

  - `renderers/*`：自定义渲染子组件（简陋版：工具调用 / 思考块 / 步骤）。

## 对外导出（契约标识符）

- `FAiChat`（主组件，`React.FC<FAiChatProps>`，`export default`）

- `FAiChatProps`（interface）

- `AgUiRendererOverrides`（interface：自定义渲染覆盖项，可选注入）

- `ArtifactRenderProps`（interface：产物渲染 props——`artifacts: Artifact[]` 产物条目列表 + `onArtifactClick?: (artifact: Artifact) => void` 点击回调）

- `AgUiChatRunState`（type：`'idle' | 'running' | 'waiting' | 'error' | 'cancelled'`）

- `DEFAULT_ROLE_CONFIG`（内置默认角色配置常量，允许 pages 引用 / 扩展）

### FAiChatProps（最小必填 / 最大选填）

遵循「最小必填可快速开始（内置大量默认值）/ 最大选填最大化灵活度」原则。**唯一必填** **`agent`**；其余内置默认或选填。

| 分层          | 字段                 | 必填 | 默认 / 说明                                                                                                                   |
| ----------- | ------------------ | -- | ------------------------------------------------------------------------------------------------------------------------- |
| 最小必填        | `agent`            | ✅  | `ChatAgentSurface`（pages 构造的自建 `ChatAgent`，两段式传输：POST 发送 + GET SSE 通道）；组件不自行构造业务 agent                                    |
| **受控身份**    | `conversationId`   | 否  | 单一会话身份（ADR-014）：`null`=草稿；变化时经 `agent.attach` 切换 + 重置内部画布（草稿确认不重置）；不再经 `key` 重挂载                     |
| 身份          | `roleConfig`       | 否  | 内置 `DEFAULT_ROLE_CONFIG`（user="我"、assistant="AI 助手"、grey 头像）；透传 Semi，覆盖即定制                                                |
| **Semi 透传** | `dialogueProps`    | 否  | 透传 `AIChatDialogue` 原生 props（`mode`/`align`/`hints`/`markdownRenderProps`/消息回调…）                                          |
| **Semi 透传** | `inputProps`       | 否  | 透传 `AIChatInput` 原生 props（`uploadProps`/`suggestions`/`skills`/`sendHotKey`/`canSend`/`clearContentOnGenerating`…）        |
| **完全受控**    | `chats`            | 否  | 传入则切**完全受控**：组件不再自管 `chats`，改由 `onChatsChange` 上抛所有变更（含 ag-ui 增量）                                                         |
| **完全受控**    | `onChatsChange`    | 否  | 受控模式消息变更回调                                                                                                                |
| 半受控         | `initialMessages`  | 否  | 非受控模式的初始消息，默认 `[]`                                                                                                        |
| **发送前转换**   | `transformInput`   | 否  | `(messages: AgentMessage[]) => AgentMessage[]`，发送前改写 agent 的 messages 数组（加 system prompt / 附加 context / 改写文本）；默认 identity |
| **运行参数**    | `runParameters`    | 否  | 透传 `agent.runAgent(parameters)` 的 `tools`/`context`/`forwardedProps`/`resume`                                             |
| **文件上传**    | `uploadFile`       | 否  | `(conversationId: string, file: File) => Promise<{filename; path; size}>`，用户文件上传回调（pages 注入，转调 `chatService.uploadConversationFile`）；ADR-018 时序编排用（未注入时带文件发送报错） |
| 钩子          | `onMessagesChange` | 否  | 消息列表变更观测回调（受控/半受控均触发）                                                                                                     |
| 钩子          | `onRunStateChange` | 否  | 运行状态变更（`AgUiChatRunState`）                                                                                                |
| 钩子          | `onError`          | 否  | 错误回调（`RUN_ERROR` / 订阅异常 / POST 受理失败）                                                                                      |
| 钩子          | `onRunFinished`    | 否  | run 终态（success / error / cancelled）回调；pages 据此拉取该会话历史做权威刷新（补充决策 4）；`waiting` 不触发                                          |
| 钩子          | `onRunStarted`     | 否  | run 开始（`RUN_STARTED`）回调；pages 据此同步会话列表 status（发起 / resume 后置 `running`）                                                   |
| 历史同步        | `syncedMessages`   | 否  | 外部适配的后端历史消息；引用变化时非受控模式**整体替换**内部 chats（终态刷新数据通道）                                                                          |
| 渲染覆盖        | `renderers`        | 否  | `AgUiRendererOverrides`，覆盖工具/思考/步骤的简陋默认渲染                                                                                 |
| 渲染覆盖        | `emptyState`       | 否  | 无消息空态节点，默认 Semi `Empty`                                                                                                   |
| 渲染覆盖        | `onArtifactClick`  | 否  | `(artifact: Artifact) => void` 产物卡片点击回调（ADR-012 决策 3）；pages 注入打开全局 SideSheet 预览，默认无                                              |
| 杂项          | `placeholder`      | 否  | 输入框占位符                                                                                                                    |

## 关键行为约定

### 分层与依赖

- **MUST** `f-ai-chat/` 仅依赖 `@douyinfe/semi-ui`、`@/schemas`（agent 表面 / subscriber / 事件 payload 自 `schemas/agent`，ADR-006）；`@ag-ui/client` 已移除，**禁止** import 项目内 `services` / `stores` / `pages` / `router`。

- **MUST** 对外只经 `index.tsx` 暴露 `FAiChat` 与配置类型；内部 hook / adapter / renderers 不对其他模块导出。

- **MUST** 会话身份由**单一受控 `conversationId`** 驱动（ADR-014）：组件不再经 React `key` 重挂载，改由 `conversationId` prop 变化时在 `use-ag-ui-chat` 生命周期 effect 中调用 `agent.attach(conversationId)` 切换会话。`conversationId = null` 表**草稿态**。区分两类身份变化：
  - **草稿确认**（`null → id`，惰性建会话经 `registerConversation` 回写）：**不**重置内部画布，保留正在流式的首条内容；
  - **真实切换**（`id ↔ id′` 或 `id → null`）：重置内部 `chats` / steps / run 状态，保证切换干净。
  组件内部以 `mountedConvRef` 记录上次挂接会话 id 判别二者。

- **MUST** `agent` 实例由 pages 通过 props 注入；组件不自行构造业务 agent（不耦合接口路径 / 鉴权）。

### 事件适配（ag-ui → Semi，防御式增量模型）

- **MUST** 通过 `agent.runAgent(parameters, subscriber)` 传入 `AgentSubscriber`（自 `schemas/agent`），经其 per-event 回调消费事件；subscriber 的 CONTENT 回调收到**原始** **`delta`**（`@ag-ui/client` 已移除，不再有「滞后一个 delta」的 buffer 语义，ADR-006）。

- **MUST** 事件→Semi 结构的映射遵循 ADR-002 映射表 + ADR-016 口径：`TEXT_MESSAGE_*` → `OutputMessage`/`OutputText`（内容项携带 `messageId`）；`TOOL_CALL_*` → `CustomToolCall`（`TOOL_CALL_END` 的 `toolCallArgs` **MUST** 做形态归一化——对象原样透传、JSON 字符串解析为对象、数组 / 非法 JSON / 缺失 → `{}`，且解析失败**不得**抛错中断事件流；`TOOL_CALL_RESULT` 写入 `result` / `is_error`）；`REASONING_MESSAGE_*` → `Reasoning`（内容项携带 `messageId`）；`STEP_*` → `AIChatDialogue.Step`；`RUN_*` → 占位消息 `status` 流转；`CUSTOM`/`RAW`（含订阅就绪事件）→ 忽略。

- **MUST** 防御式增量模型（补充决策 3：断线重连后端**不补发**错过事件）：

  - `TOOL_CALL_START`：**立即建项**——在**当前回合助手消息**的 `content` 中按 `toolCallId` 建立 `tool_call` 项（工具名取自 START；尚无 result → 渲染 loading 状态）；重复 START **幂等**，不重复建项；无活跃回合 → 静默丢弃（孤儿 TOOL\_CALL\_START）。

  - `TEXT_MESSAGE_STARTED` / `REASONING_MESSAGE_STARTED`：在**当前回合助手消息**的 content 上**建立**带 `messageId` 的内容项（`RUN_STARTED` 可能已丢时先兜底建助手消息；重复 STARTED **幂等**，不重复建项）。

  - `TEXT_MESSAGE_CONTENT` / `REASONING_MESSAGE_CONTENT`（`delta`）：**去** **`chats`** **找含该** **`messageId`** **内容项的消息** → 有则按 `messageId` 累积 delta 并更新对应内容项；**没有（未收到过对应 STARTED）→ 静默丢弃**，不报错、不建脏数据。

  - `TEXT_MESSAGE_END` / `REASONING_MESSAGE_END`：同上查找；找到则收尾（后端若携带完整 `textMessageBuffer` 则兜底替换，否则保持已累积文本），清累积；找不到 → 静默丢弃。

  - `TOOL_CALL_ARGS`（`delta`）：**仅累积进内存缓冲**（`toolCallId → 拼接后的 JSON 片段`），**不即时写入 chats**（半截 JSON 无法渲染）；**仅作** `TOOL_CALL_END` 未携带 args 时的兜底来源，非主路径（ADR-016 决策 2）。缺 `toolCallId` 或 `delta` → 忽略。

  - `TOOL_CALL_END`：按 `toolCallId` **原位 upsert**（去重——重连 / 重复事件不重复追加；已有项时新 `name` / `args` 为空则保留旧值，防迟到 END 冲掉已建名称与入参）；`args` 取值 **MUST** 走优先级「END 携带的非空 `toolCallArgs` > `TOOL_CALL_ARGS` 累积缓冲 `JSON.parse` 成功 > `{}`」；缓冲**用后即清**（不跨 run 残留）。**无主**（无活跃回合，或 `chats` 中尚无对应 `tool_call` 项——END 先于 START 到达的乱序 / 重放场景）→ **挂起缓存**（`pendingToolCallEnds`，**不丢也不渲染**），待对应 `TOOL_CALL_START` 到达时在 START 处理中**配对合入** chats（name / args 一并采用）。

  - `TOOL_CALL_RESULT`：按 `toolCallId` 查找顶层 `tool_call` / `ask_user` 内容项并回填（`tool_call` → `result` + `is_error`；`ask_user` → 仅 `result`）；找不到（RESULT 先于 START 到达）→ **挂起缓存**（`pendingToolCallResults`，**不丢也不渲染**），待对应 `TOOL_CALL_START` 到达时配对回填。挂起队列随 run 终态（`resetRunContext`）与真实切会话**一并清空**，不跨 run 残留、不误配下一轮。

- **MUST** `RUN_STARTED` 触发 `generating=true` + 追加助手占位消息（`status=in_progress`）；`sendMessage` / `resumeRun` 时**乐观**提前插入占位消息 + 置 `generating=true` + `runState='running'`（不等 `RUN_STARTED`），`RUN_STARTED` 检测到已有占位则不重复插入；`RUN_FINISHED`（`outcome.type=success`） → `status=completed`、`generating=false`、`runState=idle`，并触发 `onRunFinished`；`RUN_FINISHED`（`outcome.type=interrupt`） → `status=completed`、`generating=false`、`runState=waiting`，并解析 `interrupts[]` 驱动 ask\_user 卡片（见「中断交互」），**不触发** `onRunFinished`；`RUN_ERROR` → `status=failed` 且 `generating=false` 并上抛 `onError` + 触发 `onRunFinished`。

- **MUST** `RUN_FINISHED` / `RUN_ERROR` 做 **runId 守卫**：只处理与当前活跃 run 匹配的事件，防止重连后上一个 run 的迟到收尾错误复位本轮状态。

- **MUST** 助手消息 `content` 的展示顺序 = **事件到达顺序**（ADR-017「自然序」）：内容项按「按 id 命中 → 原位替换（下标不动）；未命中 → 追加到末尾」维护，**MUST NOT** 按 `type` 重排。工具调用与思考过程据此**自然穿插**在正文文本之间，而非统一上提到消息顶部；`artifact` 落在首次 `ARTIFACT_UPDATED` 到达处，**不强制置尾**。与历史适配通道（保留后端块原序）口径一致，故 run 终态历史刷新**不会**造成内容项重排。

- **MUST** reasoning（思考）内容项**按轮次独立成项**：以 `reasoningMessageId` 为稳定 id，每轮各占一条 `{ type:'reasoning', id, content: output_text[] }`，**不聚合为单条、不标注 `count`**，各轮按起始顺序平铺；两条通道口径一致（历史适配通道亦每块独立成项），确保终态历史回落与流式展示对齐。

- **MUST** artifact（产物）内容项**每条助手消息至多一项**（ADR-016 决策 3）：`ARTIFACT_UPDATED`（`artifact-updated`）事件在当前回合助手消息的 `{ type:'artifact', artifacts: Artifact[] }` 项内按 `path` upsert——命中同 `path` 只更新 `size`（`suffix` / `path` 保持首次值），未命中则追加新条目；尚无该项时新建聚合项；无活跃回合 → 静默丢弃（孤儿 ARTIFACT\_UPDATED）。与历史适配通道「每 batch 聚合为一项」粒度一致。

- **MUST NOT** 组件内部向 `@/schemas/chat.ts` 的业务 `ChatMessage` 做反向耦合；业务↔组件消息同步由 pages 经 `onMessagesChange` 负责。

### 受控与生命周期

### 受控模式（半受控 / 完全受控）

- **MUST** 支持两种模式：未传 `chats` → **半受控**（组件自管 `chats`，`initialMessages` 为初值，`onMessagesChange` 观测）；传入 `chats` → **完全受控**（组件不自管，所有变更含 ag-ui 增量经 `onChatsChange` 上抛，由 pages 决定如何回写）。

- **MUST** 完全受控模式下，ag-ui 事件产生的增量更新（占位消息追加、`content` 增量、`status` 流转）**MUST** 经 `onChatsChange` 上抛，由 pages 回写 `chats` 驱动渲染；组件不得在受控模式下擅自持有影子状态。

- **MUST** `generating` 始终由组件内部状态驱动（不要求 pages 受控），无论 chats 是否受控。

### 生命周期与发送

- **MUST** `onMessageSend` → 经 `transformInput`（默认 identity）改写 → 构造 `RunAgentInput` + `runParameters` → 调 `agent.runAgent()`；`onStopGenerate` → `agent.abortRun()`（`POST /chat/stop`，协作式停止），占位消息置 `status=cancelled`，`generating=false`，并触发 `onRunFinished`（终态刷新，后端落库内容为准）。

- **MUST** 事件消费经 `agent.runAgent(parameters, subscriber)` 的 per-run subscriber 模式；`runAgent` 的 Promise 解析于 **POST 受理**（两段式下 POST 仅是触发信号，ADR-006），run 的终态由事件驱动；POST 受理失败（如 `running` 态 422）→ reject → 占位消息置 `status=failed` 并上抛 `onError`。

- **MUST** 组件经 lifecycle effect 按受控 `conversationId` 调用 `agent.attach(conversationId)` 挂接会话（ADR-014：attach 内部打开该会话 GET 通道 / 草稿 `null` 关闭通道，含进行中 run 的事件流）；`conversationId` 变化即重挂接（幂等：同 id 直接返回）。卸载时调用 `agent.dispose()` 关闭通道 + 清订阅者（**不** `POST /chat/stop`——run 继续后端执行，可刷新回来续接），避免 setState on unmounted。通道断线重连由 agent 层负责（指数退避重开）。

- **MUST** `onMessagesChange`（半受控）/ `onChatsChange`（受控）在消息列表每次变更时触发。

- **MUST NOT** `generating=true` 或 `runState='waiting'` 期间允许再次发起普通 `runAgent`（前端禁用发送，`AIChatInput` 显示停止按钮 / 禁用态）；`waiting` 态的答案只能经 ask\_user 卡片提交（走 resume）。

### 文件上传（ADR-018）

- **MUST** 经 `AIChatInput.uploadProps.customRequest` 承载「上传时序判断」：读取 `conversationId ?? agent.threadId`——
  - 有会话 id 且已注入 `uploadFile` → **立即上传**，成功后 `onSuccess(resp)` 把 `path` 回填进 Semi FileItem（经 `response.path`）；失败 `onError`（Semi 保留上传失败态）。
  - 无会话 id（首聊草稿）/ 未注入 `uploadFile` → **挂起不当即 resolve**，文件停留在附件列表，发送时再传。
  - 依赖：Semi `canSend()` 只检查「有文本或附件」、不检查上传状态，故首聊挂起不会死锁输入框。

- **MUST** `sendMessage(text, attachments?)` 内统一编排挂起附件上传：对仍无 `path` 的附件——未注入 `uploadFile` 先报 `onError` 返回；否则 `agent.ensureThreadId()`（草稿惰性建会话、回填 id，ADR-014）→ 逐个 `uploadFile` 回填 `path`；已带 `path` 的附件（续聊 attach 即传）不再上传。组装用户消息：**有文件 → 块数组** `[{type:'text', text}, ...uploadedPaths.map(path => {type:'file', path})]`；**无文件 → 纯字符串**（对齐后端 untagged，行为不回归）。

- **MUST** `onMessageSend` 从 `content` 提取文本 + 归一附件（Semi FileItem → 待发送元 `{file, name, path?}`，`response.path` 即已上传 path）；文本或附件任一存在即发送（纯文件消息合法）。

- **MUST** 自定义渲染覆盖 `renderers.file`（`AgUiRendererOverrides.file`）承接 `{path}` 渲染用户文件块；内置默认复用 `ArtifactCardItem artifact={{path}}`（自动推导标题/后缀，ADR-018）。

### 终态历史刷新（补充决策 4）

- **MUST** 每次 run 进入终态（success / error / cancelled）后触发 `onRunFinished`，由 pages 拉取该会话历史做**权威刷新**（补齐断线丢失 delta、工具结果等后端落库内容）；`waiting`（ask\_user 中断）是暂停态，**不触发**。

- **MUST** 刷新数据经 `syncedMessages` 回灌：引用变化时，非受控模式**整体替换**内部 `chats`（受控模式由父组件自行回写 `chats`）；组件不直连 service（拉取编排在 pages/store，组件只发信号 + 收替换数据）。

- **MUST** `syncedMessages` 仅按**引用变化**生效（pages 以 memo 稳定引用），避免无关状态更新误触发整体替换。

- **MUST** 整体替换仅在**流式已停**（`generating=false`）且 `syncedMessages` **非空数组**时生效：`generating=true` 或 `syncedMessages` 为空数组时即使引用变化（如草稿惰性建会话经 `registerConversation` 重置 `messages` 引发的新引用）也**跳过**，保住正在流式的展示（ADR-006 不变量：流式过程中展示不被外部引用覆盖）；空数组不覆盖是**防空覆盖守卫**——终态刷新读到空历史时不得把既有内容整体替换成空（结合 ADR-014，store 在 `registerConversation` 保留现有 messages）；替换采用渲染期「prop 变化调 state」模式一次性生效，不级联渲染。

### 会话列表状态同步

- **MUST** 每次 run 开始（`RUN_STARTED`）触发 `onRunStarted`；每次 run 进终态触发 `onRunFinished`；每次真正 run 失败（`RUN_ERROR` / POST 受理失败）触发 `onError`——由 pages 据此调用 store 的 `refreshConversation(id)`（单条拉取并合并进会话列表），同步后端 `status`（`running` / `waiting` / `stopped` / `completed` / `error`）到列表，驱动列表状态图标更新。此同步覆盖「发起 run / ask\_user 回答 resume / 停止 stop」等接口调用经后端状态变更回流的事件时刻，后端为状态权威来源。

### Semi 原生 props 透传

- **MUST** `dialogueProps` 原样透传给 `AIChatDialogue`，`inputProps` 原样透传给 `AIChatInput`。

- **MUST** 透传与组件自管字段（`chats`/`generating`/`onMessageSend`/`onStopGenerate`/`roleConfig`）冲突时，**组件自管字段优先**（透传的同名字段被忽略或合并时以组件值为准）；**SHOULD** 在开发态对冲突字段给出 console 警告。

- **MUST NOT** 因透传而破坏 ag-ui 事件→`chats` 的受控更新链路。

### 发送前转换与运行参数

- **MUST** 用户输入文本先构造 ag-ui `Message`（role='user'）经 `agent.addMessage` 注入（或经 `transformInput` 改写后 `agent.setMessages`），**不手动构造** **`RunAgentInput`**——后者由 `agent.runAgent` 内部 `prepareRunAgentInput` 自动组装（含自动生成的 `runId`/`threadId`/`state`）。

- **MUST** `transformInput`（若提供）在 `runAgent` 调用前同步执行，接收 `[...agent.messages, newUserMessage]` 返回新的 `Message[]`，供 `agent.setMessages`；默认 identity（不传即直接 `addMessage`）。

- **MUST** `runParameters`（若提供）原样传入 `agent.runAgent(parameters, subscriber)`，承载 `tools`/`context`/`forwardedProps`；**不含**用户消息（消息经 addMessage 注入）。`resume` 由组件内部状态机在 ask\_user 恢复场景自动注入（见「中断交互」），不经 pages `runParameters` prop。

- **MUST NOT** `transformInput` 产生副作用（如直接 mutate 入参）；**SHOULD** 返回新数组。

### 中断交互（ask\_user / resume，ADR-005 落地）

- **MUST** ask\_user 问答卡片的数据统一为 `AskUserMessage`（chats 列表中的一种特殊消息），由两个通道各自映射产生：

  - **通道一（历史消息）**：`adaptMessages` 聚合完成后，将 `tool_use{name='ask_user'}` 映射为 `AskUserMessage`；`result` 字段：跨 batch 匹配到配对 `tool_result` 就带，没匹配到就不带。

  - **通道二（运行时流式）**：`RUN_FINISHED` 且 `outcome.type === 'interrupt'` 时进入 `runState='waiting'`（非 `idle`），`generating=false`，占位消息置 `status=completed`；将 `interrupts[]` 直接映射为 `AskUserMessage`（不带 `result`）。随后后端发 `TOOL_CALL_RESULT` 事件时，将 result 更新进对应 `AskUserMessage`。

- **MUST NOT** 拼接 `TOOL_CALL_ARGS` delta 来渲染 **ask_user 卡片**（通道二靠 `interrupts[].metadata`，通道一靠 `tool_use.input`，两者数据一致且完整）。此限制**不适用于普通工具调用**——`tool_call` 项的 `args` 允许在 `TOOL_CALL_END` 未携带入参时回退 `TOOL_CALL_ARGS` 缓冲（见 §事件适配）。

- **MUST** `AskUserCard` 的 UI 状态由 **`result`** **有无 +** **`conversation.status`** **+** **`submitting`** 决定（`conversation.status` 由 pages 经 props 传入，`submitting` 由组件内部 `generating` 注入）：

  - **可交互**：`!hasResult && conversation.status !== 'running' && !submitting` → 渲染输入控件（按 `type`：`text` → TextArea / `single_select` → RadioGroup / `multi_select` → CheckboxGroup）+ 提交按钮。

  - **disabled**：`hasResult || conversation.status === 'running' || submitting` → 输入控件 + 提交按钮置灰；`hasResult` 时并展示 `result` 内容。

- **MUST** 提交后乐观回填 `result`（组件在 `resumeRun` 时立即将答案写入 chats 中对应 `AskUserMessage.result`），卡片立即变 disabled，不依赖后续 `TOOL_CALL_RESULT` 事件驱动。

- **MUST** 提交回调（`onSubmit`）由 `FAiChat` 注入：内部检查 `runState==='waiting'` 时构造 `ResumeEntry[]` 经 `agent.runAgent({ resume })` 发起恢复 run（`resolved` 时 `payload` = 用户输入/选择值，`string` 或 `string[]` 按 `type`；`cancelled` 时无 `payload`）；非 waiting 态不发生提交。

- **MUST** `resume[].interruptId` 回填 `interrupt.id`（= `tool_use_id` = `call_id`，贯穿工具调用→中断事件→恢复请求全链路）。

- **MUST** `waiting` 态输入框禁用（见「生命周期与发送」锁定条件）；恢复 run（resume）后回到 `running`，正常流式。

### 自定义渲染

- **MUST** 工具调用 / 思考块 / 步骤提供简陋默认渲染（基于 Semi 组件 + 设计 token，不追求美观）。

- **MUST** 工具调用默认渲染（`renderers/tool-call-renderer.tsx`，ADR-016 决策 4）：每条 `tool_call` **独立渲染**（无分组、无计数折叠头）。**状态标签**：无 `result` = loading（`IconSpin` + `light-blue`）、失败（`is_error`）= `IconClose` + `red`、成功 = `IconTick` + `green`；标签内显示工具名（配 `IconWrench`）。**调用详情**（`Collapse`，`itemKey='toolDetail'`）**默认折叠**，标题「调用详情」，内部分「入参」与「结果」两块——入参为 `JSON.stringify(args, null, 2)` 的 `<pre>`，结果保持后端**原文**（不二次格式化，避免破坏脚本输出 / 文件路径）；二者皆空时不渲染详情面板（流式中尚未收到 `TOOL_CALL_END` 的极短窗口）。

- **MUST** 产物默认渲染（`renderers/artifact-renderer.tsx`）：卡片化展示产物条目（`Artifact`，`{path,suffix?,size?}`），图标/主题色按后缀映射；**MUST** 默认 artifact renderer 把 `onArtifactClick` 透传到每张卡片（卡片点击上抛该 artifact，pages 打开全局预览，ADR-012 决策 3）；用户经 `renderers.artifact` 自定义产物渲染时自行处理点击回调，组件不强制注入。

- **MUST** 用户文件块默认渲染（`renderers/file-renderer.tsx`，ADR-018）：接收 `{ path }`，复用 `ArtifactCardItem artifact={{ path }}`（自动推导标题/后缀）；经 `renderers.file` 覆盖自定义。

- **MUST** 支持 `renderers`（`AgUiRendererOverrides`）覆盖上述三类渲染，pages 可注入精装版而不改核心。

- **SHOULD** 样式使用 Semi 设计 token（`var(--semi-color-*)`），不散落硬编码颜色。

### 输入框配置区（选模型 / MCP / 技能 / Agent）

- **MUST** `AIChatInput` 内置 `renderConfigureArea`（渲染 `InputConfigureArea`）——输入框配置区提供**选模型 / 选 MCP / 选技能 / 选 Agent** 四个控件，参考 Semi 官方 AIChatInput 配置区示例（`Configure.Select` / `Configure.Mcp`）。

- **MUST** 模型控件接入后端 `/models` 精简列表（ADR-011 §5，见步骤 6 / 步骤 7 契约同步）：

  - 选项经 `FAiChatProps.modelOptions` 注入（类型 `ModelSelectOption[]`），`InputConfigureArea` 仅消费 props，**不** import services。

  - `ModelSelectOption` 为 `{ value: model_id, label: model_name, group?: provider_name }`：`label` **仅模型名**，provider 名移至 `group`。

  - 模型控件渲染**按 provider 分组**：以 `Select.OptionGroup`（组标题 = `group`）+ `Select.Option` 的 children 方式实现（Semi 的 `optionList` 不支持分组），无 `provider_name` 的模型归入「其他」组；分组数据由 `services/model.listOptions()` 将 `/models` 返回项转换（含 `provider_name`）后注入。

  - 空数组 / 缺省 → **不渲染**模型控件（不再有 `gpt-4o` / `claude-3.5` 静态占位）；模型控件为**受控**：`value`（`selectedModelId`）回读选中、`onChange`（`onModelSelect`）上报变更。

  - 数据来源：pages 挂载时 `modelService.listOptions()` 拉取一次 `/models`，选中 `modelId` 注入 `FAiChatProps`（`modelOptions` / `selectedModelId` / `onModelSelect`）；选中 `model_id` 作为惰性建会话的 `createConversation.model_id`（覆盖 `DEFAULT_MODEL`，见 `services/chat.ts`）。

- **MUST** agent 控件接入后端 `/agent/list` 已启用列表（ADR-032）：

  - 选项经 `FAiChatProps.agentOptions` 注入（类型 `AgentSelectOption[]`），`InputConfigureArea` 仅消费 props，**不** import services。

  - `AgentSelectOption` 为 `{ value: agent_id, label: agent_name, description? }`：`value` 用 agent\_id（雪花 ID 十进制字符串，禁止转 Number）。

  - 空数组 / 缺省 → **不渲染** agent 控件；agent 控件为**受控**：`value`（`selectedAgentId`）回读选中、`onChange`（`onAgentSelect`）上报变更。

  - 数据来源：pages 挂载时 `agentService.listOptions()` 拉取一次 `/agent/list`（仅保留 `enabled` 项），选中 `agent_id` 注入 `FAiChatProps`（`agentOptions` / `selectedAgentId` / `onAgentSelect`）；选中 `agent_id` 作为惰性建会话的 `createConversation.agent_id` 绑定（ADR-032 决策 1：每个对话绑定一次；未选则不绑定、走现状装配，见 `services/chat.ts`）；会话切换时按 `Conversation.agent_id` 回显选中。

- **MUST** 每个 `Configure.Select` 以 `field` 唯一标识（`model` / `agent` / `skill`）；`Configure.Mcp` 对齐 `McpOption`（`value` / `label` / `icon`），`showConfigure=false` 不展示配置按钮。

- **MUST** 占位选项数据在 `input-configure-area.tsx` 顶部集中定义并导出常量（`MCP_OPTIONS` / `SKILL_OPTIONS`，模型 / agent 控件均已无静态选项、接入后端真实列表），便于后续替换 MCP / 技能为后端真实列表。

- **MUST NOT** 组件内直接调用数据层 / service 获取真实选项；保留经 props 注入，保持 `f-ai-chat/` 不反向依赖 `services`（ADR-011 §5）。

- **MUST NOT** 平台支持 BYOK：`/models` 仅返回超管启用的模型且不含任何密钥，前端选择控件无个人 api-key 输入项。

## 边界条件

- **agent 未传入**：`agent` 为 `FAiChatProps` 必填字段，类型层即强制；运行时不应出现空值场景。

- **通道断线 / 网络中断**：GET 通道断线由 agent 层重连（指数退避），**不**立即上抛 `onError`；断线期间错过的事件后端**不补发**，孤儿 delta/end（未收到对应 STARTED）经防御机制**静默丢弃**；真正的 run 失败（`RUN_ERROR` / POST 受理失败）才置 `status=failed` + 复位 `generating` + 上抛 `onError`。

- **刷新发生在 running 态**：进行中 run 的增量不回显（孤儿事件静默丢弃）；run 终态的历史刷新（补充决策 4）或用户切回该会话（重挂载拉历史）后展示对齐后端。

- **中断态（waiting）刷新恢复**：刷新页面后 `RUN_FINISHED` 事件丢失，**MUST** 经 pages 读取 `Conversation.status==='waiting'` 锁定输入框并提示；完整重建中断卡片留待后端确认刷新取 `interrupts` 接口后接入。

- **未覆盖事件**（`STATE_*` / `ACTIVITY_*` / 多模态 / RAW）：**MUST** 不报错，**SHOULD** 忽略；不渲染。

- **组件卸载时仍在 running**：**MUST** `agent.dispose()`（关闭通道 + 清订阅者，不 POST stop），避免 setState on unmounted；run 继续后端执行，可刷新回来续接。

- **类型收窄**：禁止 `as any` / `as unknown as` / `@ts-ignore`。

## 未覆盖（留待后续迭代）

- `STATE_*` / `ACTIVITY_*` 的结构化渲染与共享状态同步。

- ~~Human-in-the-Loop 中断交互（`Interrupt`~~ ~~/~~ ~~`resume`）~~（已由 [ADR-005](../decisions/005-ask-user-interrupt-resume.md) 落地，见「中断交互」）。

- Generative UI、多模态（image/audio/video/document）内容渲染。

- ~~断线重连~~（已由 [ADR-006](../decisions/006-chat-transport-split.md) / `ChatAgent` 落地：指数退避重连 + 孤儿事件静默丢弃）；消息反馈（点赞/点踩/复制/删除/重置）业务落地。

- 性能优化（增量渲染节流、虚拟列表）。

- ~~输入框配置区接入后端模型列表~~（模型已接入 `/models`，见 ADR-011 §5 与「输入框配置区」）；~~Agent~~（agent 已接入 `/agent/list` 已启用列表，选项经 `agentOptions` 注入、选中 `agent_id` 在惰性建会话时绑定，见 ADR-032 与「输入框配置区」）；MCP / 技能 配置区仍为占位，待后端提供对应列表接口后经 props / 配置注入真实选项，并将选择值（启用 MCP / 技能 / Agent）传入 `runParameters`（`tools` / `context` / `forwardedProps`）参与 run。

