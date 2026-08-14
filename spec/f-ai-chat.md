# f-ai-chat 封装组件行为契约

> 本契约描述 `components/f-ai-chat/`（Semi-UI × `@ag-ui/client` 深度封装组件）对外暴露的确定性行为。
> 决策依据见 [decisions/002-semi-agui-chat-wrapper.md](../decisions/002-semi-agui-chat-wrapper.md)。
> 关联：细化 [decisions/001-chat-page-ai-components.md](../decisions/001-chat-page-ai-components.md) 决策#4 的流式落点；中断交互由 [decisions/005-ask-user-interrupt-resume.md](../decisions/005-ask-user-interrupt-resume.md) 落地。
> 版本基线：`@ag-ui/client@0.0.57` / `@douyinfe/semi-ui@^2.102.0`。

## 模块职责

- **`components/f-ai-chat/`**：把 Semi Ai 组件（`AIChatDialogue` / `AIChatInput`）与 ag-ui 协议桥接的通用、配置驱动的开箱即用对话组件。
  - `index.tsx`：`FAiChat` 主组件，对外唯一入口。
  - `use-ag-ui-chat.ts`：内部 hook，消费 `AgentSubscriber` 维护消息 / 生成状态。
  - `ag-ui-adapter.ts`：内部纯函数，ag-ui 事件 → Semi `Message` / `ContentItem`。
  - `types.ts`：组件 props / 配置类型（仅依赖 ag-ui 类型 + `@/schemas`）。
  - `renderers/*`：自定义渲染子组件（简陋版：工具调用 / 思考块 / 步骤）。

## 对外导出（契约标识符）

- `FAiChat`（主组件，`React.FC<FAiChatProps>`，`export default`）
- `FAiChatProps`（interface）
- `AgUiRendererOverrides`（interface：自定义渲染覆盖项，可选注入）
- `AgUiChatRunState`（type：`'idle' | 'running' | 'waiting' | 'error' | 'cancelled'`）
- `DEFAULT_ROLE_CONFIG`（内置默认角色配置常量，允许 pages 引用 / 扩展）

### FAiChatProps（最小必填 / 最大选填）

遵循「最小必填可快速开始（内置大量默认值）/ 最大选填最大化灵活度」原则。**唯一必填 `agent`**；其余内置默认或选填。

| 分层 | 字段 | 必填 | 默认 / 说明 |
|------|------|------|-------------|
| 最小必填 | `agent` | ✅ | `AbstractAgent`（pages 构造的 `HttpAgent` 或自定义）；组件不自行构造业务 agent |
| 身份 | `roleConfig` | 否 | 内置 `DEFAULT_ROLE_CONFIG`（user="我"、assistant="AI 助手"、grey 头像）；透传 Semi，覆盖即定制 |
| **Semi 透传** | `dialogueProps` | 否 | 透传 `AIChatDialogue` 原生 props（`mode`/`align`/`hints`/`markdownRenderProps`/消息回调…） |
| **Semi 透传** | `inputProps` | 否 | 透传 `AIChatInput` 原生 props（`uploadProps`/`suggestions`/`skills`/`sendHotKey`/`canSend`/`clearContentOnGenerating`…） |
| **完全受控** | `chats` | 否 | 传入则切**完全受控**：组件不再自管 `chats`，改由 `onChatsChange` 上抛所有变更（含 ag-ui 增量） |
| **完全受控** | `onChatsChange` | 否 | 受控模式消息变更回调 |
| 半受控 | `initialMessages` | 否 | 非受控模式的初始消息，默认 `[]` |
| **发送前转换** | `transformInput` | 否 | `(messages: Message[]) => Message[]`，发送前改写 agent 的 messages 数组（加 system prompt / 附加 context / 改写文本）；默认 identity |
| **运行参数** | `runParameters` | 否 | 透传 `agent.runAgent(parameters)` 的 `tools`/`context`/`forwardedProps`/`resume` |
| 钩子 | `onMessagesChange` | 否 | 消息列表变更观测回调（受控/半受控均触发） |
| 钩子 | `onRunStateChange` | 否 | 运行状态变更（`AgUiChatRunState`） |
| 钩子 | `onError` | 否 | 错误回调（`RUN_ERROR` / 订阅异常） |
| 渲染覆盖 | `renderers` | 否 | `AgUiRendererOverrides`，覆盖工具/思考/步骤的简陋默认渲染 |
| 渲染覆盖 | `emptyState` | 否 | 无消息空态节点，默认 Semi `Empty` |
| 杂项 | `placeholder` | 否 | 输入框占位符 |

## 关键行为约定

### 分层与依赖

- **MUST** `f-ai-chat/` 仅依赖 `@douyinfe/semi-ui`、`@ag-ui/client`、`@/schemas`；**禁止** import 项目内 `services` / `stores` / `pages` / `router`。
- **MUST** 对外只经 `index.tsx` 暴露 `FAiChat` 与配置类型；内部 hook / adapter / renderers 不对其他模块导出。
- **MUST** `agent` 实例由 pages 通过 props 注入；组件不自行构造业务 agent（不耦合接口路径 / 鉴权）。

### 事件适配（ag-ui → Semi）

- **MUST** 通过 `agent.runAgent(parameters, subscriber)` 传入 `AgentSubscriber`，经其 per-event 回调消费事件（ag-ui 推荐模式）。
- **MUST** 事件→Semi 结构的映射遵循 ADR-002 映射表：`TEXT_MESSAGE_*` → `OutputMessage`/`OutputText`；`TOOL_CALL_*` → `CustomToolCall`（`TOOL_CALL_RESULT` 写入 `result`）；`REASONING_MESSAGE_*` → `Reasoning`；`STEP_*` → `AIChatDialogue.Step`；`RUN_*` → 占位消息 `status` 流转；`CUSTOM`/`RAW` → `CustomObject`。
- **MUST** `RUN_STARTED` 触发 `generating=true` + 追加助手占位消息（`status=in_progress`）；`sendMessage` / `resumeRun` 时**乐观**提前插入占位消息 + 置 `generating=true` + `runState='running'`（不等 `RUN_STARTED`），`RUN_STARTED` 检测到已有占位则不重复插入；`TEXT_MESSAGE_END` / `REASONING_MESSAGE_END` 携带最终完整 buffer，**MUST** 在 END 事件中补全最后一段 delta（`@ag-ui/client` 的 CONTENT 事件回调收到的是不含当前 delta 的 buffer，delta 在回调返回后才追加）；`RUN_FINISHED`（`outcome.type=success`） → `status=completed`、`generating=false`、`runState=idle`；`RUN_FINISHED`（`outcome.type=interrupt`） → `status=completed`、`generating=false`、`runState=waiting`，并解析 `interrupts[]` 驱动 ask_user 卡片（见「中断交互」）；`RUN_ERROR` → `status=failed` 且 `generating=false` 并上抛 `onError`。
- **SHOULD** 文本 / 工具参数 / 思考 以增量 delta 累积，逐次更新受控 `chats` 以实现逐字渲染（性能不足时再做节流，非 v1 必需）。
- **MUST** 助手消息 `content` 的展示顺序固定为：`reasoning`（思考）→ `tool_call_group`（工具调用组）→ `ask_user`（问答卡片）→ `message`（文本），与事件到达顺序无关；每次 content 增量更新后按此顺序稳定排序（同类型保持相对顺序，经 `ag-ui-adapter` 的 `sortContentItems` / `withSortedContent` 统一实现，历史适配通道复用）。
- **MUST NOT** 组件内部向 `@/schemas/chat.ts` 的业务 `ChatMessage` 做反向耦合；业务↔组件消息同步由 pages 经 `onMessagesChange` 负责。

### 受控与生命周期

### 受控模式（半受控 / 完全受控）

- **MUST** 支持两种模式：未传 `chats` → **半受控**（组件自管 `chats`，`initialMessages` 为初值，`onMessagesChange` 观测）；传入 `chats` → **完全受控**（组件不自管，所有变更含 ag-ui 增量经 `onChatsChange` 上抛，由 pages 决定如何回写）。
- **MUST** 完全受控模式下，ag-ui 事件产生的增量更新（占位消息追加、`content` 增量、`status` 流转）**MUST** 经 `onChatsChange` 上抛，由 pages 回写 `chats` 驱动渲染；组件不得在受控模式下擅自持有影子状态。
- **MUST** `generating` 始终由组件内部状态驱动（不要求 pages 受控），无论 chats 是否受控。

### 生命周期与发送

- **MUST** `onMessageSend` → 经 `transformInput`（默认 identity）改写 → 构造 `RunAgentInput` + `runParameters` → 调 `agent.runAgent()`；`onStopGenerate` → `agent.abortRun()`，占位消息置 `status=cancelled`，`generating=false`。
- **MUST** 订阅经 `agent.runAgent(parameters, subscriber)` 的 per-run subscriber 模式（ag-ui 官方推荐）消费事件；subscriber 生命周期与单次 run 绑定，无需挂载时 `agent.subscribe()`。
- **MUST** 组件卸载时若仍在 running，调用 `agent.abortRun()` 中断当前 run，避免 setState on unmounted（per-run subscriber 随 run 中断自动停止回调）。
- **MUST** `onMessagesChange`（半受控）/ `onChatsChange`（受控）在消息列表每次变更时触发。
- **MUST NOT** `generating=true` 或 `runState='waiting'` 期间允许再次发起普通 `runAgent`（前端禁用发送，`AIChatInput` 显示停止按钮 / 禁用态）；`waiting` 态的答案只能经 ask_user 卡片提交（走 resume）。

### Semi 原生 props 透传

- **MUST** `dialogueProps` 原样透传给 `AIChatDialogue`，`inputProps` 原样透传给 `AIChatInput`。
- **MUST** 透传与组件自管字段（`chats`/`generating`/`onMessageSend`/`onStopGenerate`/`roleConfig`）冲突时，**组件自管字段优先**（透传的同名字段被忽略或合并时以组件值为准）；**SHOULD** 在开发态对冲突字段给出 console 警告。
- **MUST NOT** 因透传而破坏 ag-ui 事件→`chats` 的受控更新链路。

### 发送前转换与运行参数

- **MUST** 用户输入文本先构造 ag-ui `Message`（role='user'）经 `agent.addMessage` 注入（或经 `transformInput` 改写后 `agent.setMessages`），**不手动构造 `RunAgentInput`**——后者由 `agent.runAgent` 内部 `prepareRunAgentInput` 自动组装（含自动生成的 `runId`/`threadId`/`state`）。
- **MUST** `transformInput`（若提供）在 `runAgent` 调用前同步执行，接收 `[...agent.messages, newUserMessage]` 返回新的 `Message[]`，供 `agent.setMessages`；默认 identity（不传即直接 `addMessage`）。
- **MUST** `runParameters`（若提供）原样传入 `agent.runAgent(parameters, subscriber)`，承载 `tools`/`context`/`forwardedProps`；**不含**用户消息（消息经 addMessage 注入）。`resume` 由组件内部状态机在 ask_user 恢复场景自动注入（见「中断交互」），不经 pages `runParameters` prop。
- **MUST NOT** `transformInput` 产生副作用（如直接 mutate 入参）；**SHOULD** 返回新数组。

### 中断交互（ask_user / resume，ADR-005 落地）

- **MUST** ask_user 问答卡片的数据统一为 `AskUserMessage`（chats 列表中的一种特殊消息），由两个通道各自映射产生：
  - **通道一（历史消息）**：`adaptMessages` 聚合完成后，将 `tool_use{name='ask_user'}` 映射为 `AskUserMessage`；`result` 字段：跨 batch 匹配到配对 `tool_result` 就带，没匹配到就不带。
  - **通道二（运行时流式）**：`RUN_FINISHED` 且 `outcome.type === 'interrupt'` 时进入 `runState='waiting'`（非 `idle`），`generating=false`，占位消息置 `status=completed`；将 `interrupts[]` 直接映射为 `AskUserMessage`（不带 `result`）。随后后端发 `TOOL_CALL_RESULT` 事件时，将 result 更新进对应 `AskUserMessage`。
- **MUST NOT** 拼接 `TOOL_CALL_ARGS` delta 来渲染卡片（通道二靠 `interrupts[].metadata`，通道一靠 `tool_use.input`，两者数据一致且完整）。
- **MUST** `AskUserCard` 的 UI 状态由 **`result` 有无 + `conversation.status` + `submitting`** 决定（`conversation.status` 由 pages 经 props 传入，`submitting` 由组件内部 `generating` 注入）：
  - **可交互**：`!hasResult && conversation.status !== 'running' && !submitting` → 渲染输入控件（按 `type`：`text` → TextArea / `single_select` → RadioGroup / `multi_select` → CheckboxGroup）+ 提交按钮。
  - **disabled**：`hasResult || conversation.status === 'running' || submitting` → 输入控件 + 提交按钮置灰；`hasResult` 时并展示 `result` 内容。
- **MUST** 提交后乐观回填 `result`（组件在 `resumeRun` 时立即将答案写入 chats 中对应 `AskUserMessage.result`），卡片立即变 disabled，不依赖后续 `TOOL_CALL_RESULT` 事件驱动。
- **MUST** 提交回调（`onSubmit`）由 `FAiChat` 注入：内部检查 `runState==='waiting'` 时构造 `ResumeEntry[]` 经 `agent.runAgent({ resume })` 发起恢复 run（`resolved` 时 `payload` = 用户输入/选择值，`string` 或 `string[]` 按 `type`；`cancelled` 时无 `payload`）；非 waiting 态不发生提交。
- **MUST** `resume[].interruptId` 回填 `interrupt.id`（= `tool_use_id` = `call_id`，贯穿工具调用→中断事件→恢复请求全链路）。
- **MUST** `waiting` 态输入框禁用（见「生命周期与发送」锁定条件）；恢复 run（resume）后回到 `running`，正常流式。

### 自定义渲染

- **MUST** 工具调用 / 思考块 / 步骤提供简陋默认渲染（基于 Semi 组件 + 设计 token，不追求美观）。
- **MUST** 支持 `renderers`（`AgUiRendererOverrides`）覆盖上述三类渲染，pages 可注入精装版而不改核心。
- **SHOULD** 样式使用 Semi 设计 token（`var(--semi-color-*)`），不散落硬编码颜色。

## 边界条件

- **agent 未传入**：`agent` 为 `FAiChatProps` 必填字段，类型层即强制；运行时不应出现空值场景。
- **订阅异常 / 网络中断**：**MUST** 上抛 `onError`，占位消息置 `status=failed`，复位 `generating`，不残留 `in_progress`。
- **中断态（waiting）刷新恢复**：刷新页面后 `RUN_FINISHED` 事件丢失，**MUST** 经 pages 读取 `Conversation.status==='waiting'` 锁定输入框并提示；完整重建中断卡片留待后端确认刷新取 `interrupts` 接口后接入。
- **未覆盖事件**（`STATE_*` / `ACTIVITY_*` / 多模态）：**MUST** 不报错，**SHOULD** 透传给 `onMessagesChange`/`onRunStateChange` 或忽略；不渲染。
- **组件卸载时仍在 running**：**MUST** `unsubscribe()` 并视需要 `abortRun()`，避免 setState on unmounted。
- **类型收窄**：禁止 `as any` / `as unknown as` / `@ts-ignore`。

## 未覆盖（留待后续迭代）

- `STATE_*` / `ACTIVITY_*` 的结构化渲染与共享状态同步。
- ~~Human-in-the-Loop 中断交互（`Interrupt` / `resume`）~~（已由 [ADR-005](../decisions/005-ask-user-interrupt-resume.md) 落地，见「中断交互」）。
- Generative UI、多模态（image/audio/video/document）内容渲染。
- 断线重连、消息反馈（点赞/点踩/复制/删除/重置）业务落地。
- 性能优化（增量渲染节流、虚拟列表）。
