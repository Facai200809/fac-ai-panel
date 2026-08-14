# 002-semi-agui-chat-wrapper

- 状态：Accepted
- 日期：2026-08-11
- 关联：细化 [001-chat-page-ai-components](./001-chat-page-ai-components.md) 决策#4 的「流式落点」

## 背景与问题

ADR-001 确立 chat 页面用 Semi `AIChatDialogue` + `AIChatInput`，发送走 SSE / `@ag-ui/client` 流式，并把流式接入放在 `services`（订阅）+ `stores`（增量更新）+ `pages`（受控渲染），「不污染 components」。

进一步落地时发现：

1. **Semi Ai 组件与 ag-ui 之间缺适配层**：`AIChatDialogue` 只内置 OpenAI Response / Chat Completion 的 Adapter（`streamingResponseToMessage` 等），**没有 ag-ui 事件 → `Message`/`ContentItem` 的映射**。ag-ui 协议有 30+ 种标准事件（`TEXT_MESSAGE_*` / `TOOL_CALL_*` / `REASONING_*` / `STEP_*` / `RUN_*` / `STATE_*` …），需逐类归一为 Semi 可渲染结构。
2. **每个用 ag-ui 的页面都会重复这套映射**：chat、agent、skill 等页面若各自在 service+store 手写事件状态机，会产生脚本堆叠式屎山（违反 `coding-rule.md` §9）。
3. **用户目标**：把 Semi-UI 与 `@ag-ui/client` 做一层深层次封装，产出「配置必要参数即可开箱即用」的组件，渲染先用简陋版，后续逐步打磨样式。

待决策：是否造这套轮子、放在哪、如何分层、覆盖哪些事件、与既有 store/service 边界如何划分。

## 决策

### 1. 造轮子成立（已满足造轮子规则 §9 的全部前置条件）

- **Semi-UI 优先已穷尽**：Semi 的 Ai 组件是渲染底座，但**不提供 ag-ui 适配**；按领域红线优先级（直接用 → 拼装 → 改造 → 自写），本项落在「基于 Semi Ai 组件改造扩展」，合规。
- **社区调研**：`@ag-ui/client`（v0.0.57）提供 `HttpAgent` / `AbstractAgent` / `AgentSubscriber`（per-event 回调）+ SSE/proto 解析 + 中间件；TDesign 另有 `react-chat + agui` 集成，但绑定 TDesign 体系，不可用于 Semi。**Semi × ag-ui 桥接无现成库**。
- **充足理由**：跨页面复用（chat/agent/skill…）、消除重复状态机、把「事件→渲染」这一不稳定点收敛到单一封装，避免散落。
- **v1 克制**：简陋渲染、只覆盖核心事件，其余按需迭代（见「范围」）。

### 2. 产出形态：`components/f-ai-chat/` 一套配置驱动的开箱即用组件

主组件 `FAiChat`（`React.FC`，`f-` 前缀，kebab-case 目录 `f-ai-chat/`）：传入 `agent`（`@ag-ui/client` 的 `AbstractAgent`，由 pages 构造注入）与必要配置即可渲染完整对话（对话区 + 输入区 + 流式 + 工具/思考/步骤的简陋自定义渲染）。

组件内部结构（初版，后续可演进）：

```
components/f-ai-chat/
├── index.tsx                      # FAiChat 主组件（受控/半受控）
├── use-ag-ui-chat.ts              # 内部 hook：agent.subscribe → 消息/状态状态机
├── ag-ui-adapter.ts               # 纯函数：ag-ui 事件 → Semi Message/ContentItem
├── types.ts                       # 组件 props/配置类型（仅依赖 schemas + ag-ui 类型）
└── renderers/                     # 自定义渲染子组件（简陋版）
    ├── tool-call-renderer.tsx     # 渲染 CustomToolCall / FunctionToolCall
    ├── reasoning-renderer.tsx     # 渲染 Reasoning 思考块
    └── step-renderer.tsx          # 渲染 STEP_* 步骤（AIChatDialogue.Step）
```

> 内部文件（hook / adapter / renderers）为组件实现细节，对外只经 `index.tsx` 导出 `FAiChat` 与配置类型；不向 services/stores/pages 暴露内部模块。

### 3. 分层合规：组件依赖三方库 + schemas，数据由 props 注入

- **依赖**：`@douyinfe/semi-ui`（渲染）、`@ag-ui/client`（协议与 `AbstractAgent` 类型）、`@/schemas`（取业务类型）。三者均非项目内部「模块」，符合 `components → schemas` 红线。
- **禁止**：`f-ai-chat/` 不 `import` 项目内的 `services` / `stores` / `pages` / `router`。所需 `agent`、`roleConfig`、回调均由 pages 通过 props 注入。
- **schemas 解耦不变**：组件内部向 Semi `Message` 的适配用 ag-ui/semi 类型，**不复用** `schemas/chat.ts` 的业务 `ChatMessage`（避免 presentation 反向耦合业务领域）；业务↔组件的消息同步经回调由 pages 负责。

### 4. 事件映射（适配层核心，遵循 ag-ui 推荐消费模式）

消费 `AgentSubscriber` 的 per-event 回调（ag-ui 官方推荐），映射到 Semi `AIChatDialogue` 受控 `chats`（`Message[]`）的增量更新：

| ag-ui 事件 | 适配动作 | Semi ContentItem / 效果 |
|------------|----------|--------------------------|
| `RUN_STARTED` | `generating=true`；追加助手占位消息（`status=in_progress`） | `Message.status` |
| `TEXT_MESSAGE_START` | 为 `messageId` 开文本缓冲 | `OutputMessage` |
| `TEXT_MESSAGE_CONTENT` | 增量拼接到缓冲，更新占位消息文本 | `OutputText`（逐字渲染） |
| `TEXT_MESSAGE_END` | 收尾文本块 | `OutputMessage` |
| `TOOL_CALL_START` | 开工具调用累积（`toolCallId` / `toolCallName`） | `CustomToolCall` |
| `TOOL_CALL_ARGS` | 增量拼 `delta` 为 `input` | `CustomToolCall.input` |
| `TOOL_CALL_END` | 收尾工具调用并挂到当前消息 | `CustomToolCall` |
| `TOOL_CALL_RESULT` | 写入 `result` | `CustomToolCall.result` |
| `REASONING_MESSAGE_*` | 累积思考文本 | `Reasoning` |
| `STEP_STARTED` / `STEP_FINISHED` | 推入步骤 | `AIChatDialogue.Step` |
| `RUN_FINISHED` | `generating=false`；占位 `status=completed` | `Message.status` |
| `RUN_ERROR` | `generating=false`；占位 `status=failed`；上抛 `onError` | `Message.status` |
| `CUSTOM` / `RAW` | 透传为自定义对象 | `CustomObject` |
| `STATE_*` / `MESSAGES_SNAPSHOT` / `ACTIVITY_*` / 中断 | **v1 不渲染**，记录后透传回调（见范围） | — |

> `agent.abortRun()` 绑定 `AIChatInput.onStopGenerate` → 中断订阅，占位消息置 `cancelled`。

### 5. 开箱即用的「最小必填 / 最大选填」配置面

遵循「最小必填可快速开始（内置大量默认值）/ 最大选填最大化灵活度」原则。**最小必填只有 `agent`**，其余全部内置默认或选填。

| 分层 | 字段 | 必填 | 说明 |
|------|------|------|------|
| **最小必填** | `agent` | ✅ | `@ag-ui/client` 的 `AbstractAgent`（pages 构造的 `HttpAgent` 或自定义），组件不自行构造业务 agent |
| 选填-身份 | `roleConfig` | 否 | user/assistant/system 元数据；**内置默认**（user="我"、assistant="AI 助手"、grey 头像），透传 Semi `AIChatDialogue`，覆盖即定制 |
| 选填-**Semi 原生透传** | `dialogueProps` | 否 | 透传 `AIChatDialogue` 任意原生 props（`mode`/`align`/`hints`/`markdownRenderProps`/`onMessageCopy`…） |
| 选填-**Semi 原生透传** | `inputProps` | 否 | 透传 `AIChatInput` 任意原生 props（`uploadProps`/`suggestions`/`skills`/`sendHotKey`/`canSend`/`clearContentOnGenerating`…） |
| 选填-**完全受控** | `chats` | 否 | 受控消息列表；传入则切换为**完全受控模式**，组件不再自管 `chats`，改由 `onChatsChange` 上抛变更（供 pages 从 store 注入 / 做消息编辑/重发） |
| 选填-**完全受控** | `onChatsChange` | 否 | 受控模式下的消息变更回调（含 ag-ui 增量产生的变更） |
| 选填-半受控 | `initialMessages` | 否 | 非受控模式下的初始消息（默认 `[]`） |
| 选填-**发送前转换** | `transformInput` | 否 | `(messages: Message[]) => Message[]`，发送前改写 agent 的 messages 数组（加 system prompt / 附加 context / 改写文本），默认 identity |
| 选填-**运行参数** | `runParameters` | 否 | 透传 `agent.runAgent(parameters)` 的 `tools`/`context`/`forwardedProps`/`resume`（ag-ui 的 RunAgentParameters，不含用户消息——消息经 `agent.addMessage` 注入，由 runAgent 内部组装 RunAgentInput） |
| 选填-钩子 | `onMessagesChange` | 否 | 消息列表变更观测回调（半受控/受控均触发，供 pages 落库） |
| 选填-钩子 | `onRunStateChange` | 否 | 运行状态变更回调（`idle`/`running`/`error`/`cancelled`） |
| 选填-钩子 | `onError` | 否 | 错误回调（`RUN_ERROR` / 订阅异常） |
| 选填-渲染覆盖 | `renderers` | 否 | `AgUiRendererOverrides`，覆盖工具/思考/步骤的简陋默认渲染 |
| 选填-渲染覆盖 | `emptyState` | 否 | 无消息时的空态节点（默认 Semi `Empty`） |
| 选填-杂项 | `placeholder` | 否 | 输入框占位符 |

> **设计要点**：`roleConfig`/`emptyState` 等内置默认值使最小用法等价于 `<FAiChat agent={agent} />`；`dialogueProps`/`inputProps` 透传 + `chats`/`onChatsChange` 受控使最大用法的灵活度**不低于**直接使用 Semi 原生组件。即"开箱即用，需要时可深度定制到等同原生"。

### 范围（v1 简陋版覆盖 / 不覆盖）

**覆盖**：文本流式、工具调用（name/args/result）、思考块、步骤、生命周期（start/finish/error）、停止生成、自定义渲染占位。

**不覆盖（后续迭代）**：`STATE_*`/`ACTIVITY_*` 的结构化渲染、~~Human-in-the-Loop 中断交互~~（已由 [ADR-005](./005-ask-user-interrupt-resume.md) 落地）、Generative UI、多模态（image/audio/video/document）、断线重连、消息反馈业务落地。

### 备选方案对比

| 方案 | 优点 | 缺点 | 是否采纳 |
|------|------|------|----------|
| **A. 封装为 `components/f-ai-chat/` 组件（agent 注入）** | 跨页面复用；事件→渲染收敛一处；配置即用；符合组件分层 | 需维护一套封装 | ✅ |
| B. 每个页面在 service+store 手写事件状态机 | 无新组件 | 重复堆叠、屎山、难演进（违反 §9） | ❌ |
| C. 直接用 Semi OpenAI Adapter（`streamingResponseToMessage`） | 零封装 | 只认 OpenAI 格式，不认 ag-ui 事件；后端须是 OpenAI 流 | ❌（协议不符） |
| D. 把封装做成 `service`/`store` | 复用业务层 | 违反依赖方向（services/stores 不能依赖 components/Semi 渲染）；渲染逻辑不应下沉 | ❌ |

## 理由

1. **填补真实缺口**：Semi Ai 组件无 ag-ui 适配，`@ag-ui/client` 无渲染层，桥接是新增价值，非重复造轮子。
2. **收敛不稳定点**：ag-ui 协议仍在演进（0.0.x），事件→渲染的映射集中在一处，未来协议升级只改 `ag-ui-adapter.ts`，pages 无感。
3. **分层正确**：事件→UI 的状态机是「展示逻辑」，归 components；业务（会话列表/持久化）仍归 stores/services。组件拿 `agent` 即工作，不碰业务。
4. **跨页面复用**：chat/agent/skill 等多页面对话场景共用一套，避免 N 份手写。
5. **可渐进**：v1 简陋渲染 + renderer 覆盖点，样式与高级特性可后续替换，不阻塞。

## 正面后果

- chat/agent/skill 等页面配置一个 `agent` 即得完整 ag-ui 对话能力。
- ag-ui 事件映射单一来源，协议升级影响面最小。
- 渲染可被 pages 覆盖（`renderers` prop），样式演进不动核心。
- 半受控回调（`onMessagesChange` 等）允许 pages 与业务 store 做必要同步。

## 负面后果与缓解

- **与 ADR-001「流式落点在 services+stores」冲突**：采用 `FAiChat` 时，流式消息状态由**组件拥有**，而非 store。→ 缓解：本 ADR 显式细化 ADR-001 该条款（见修订记录），`spec/chat.md` 同步；store 仍拥有会话列表/持久化，二者职责正交。pages 可二选一（用组件 / 手写 service+store）。
- **组件内含状态逻辑**：`components` 约定为「纯展示」，但 `use-ag-ui-chat` 含订阅状态机。→ 缓解：状态机是「协议→展示」的桥接逻辑，本质服务于渲染；保持组件不依赖项目内 services/stores，依赖仅限三方库 + schemas，未违反依赖红线。
- **v1 渲染简陋**：→ 缓解：`renderers` 覆盖点 + 设计 token 化样式，后续平滑升级。
- **ag-ui 仍在 0.0.x**：API 可能变。→ 缓解：适配层隔离，封装升级收敛到一处；契约标注版本基线 `@ag-ui/client@0.0.57`。

## 修订记录

| 日期 | 变更摘要 |
|------|----------|
| 2026-08-11 | 初次建档：Semi-UI × ag-ui 深度封装组件 `FAiChat` 决策（造轮子理由 / 结构 / 事件映射 / 分层 / 范围）；细化 ADR-001 决策#4 流式落点为「组件拥有」 |
| 2026-08-11 | 决策#5 重写：props 按「最小必填/最大选填」原则重构——`roleConfig` 降为选填并内置默认（最小必填仅 `agent`）；补 Semi 原生透传（`dialogueProps`/`inputProps`）、完全受控（`chats`/`onChatsChange`）、发送前转换（`transformInput`）、运行参数（`runParameters`）、空/加载态自定义（`emptyState`/`loadingState`） |
| 2026-08-12 | §范围边界变更：「Human-in-the-Loop 中断交互」从「不覆盖」移出，由 [ADR-005](./005-ask-user-interrupt-resume.md) 落地（RUN_FINISHED.outcome.interrupts 驱动 ask_user 问答卡片 + resume 机制 + Conversation.status 输入框锁定） |
| 2026-08-14 | §3 agent 类型来源调整：`AbstractAgent` 由 `@ag-ui/client` 改为自建 agent 接口（`@ag-ui/client` 运行时依赖移除，`@ag-ui/core` 保留为类型依赖），见 [ADR-006](./006-chat-transport-split.md)；组件封装形态与事件映射决策不变 |
