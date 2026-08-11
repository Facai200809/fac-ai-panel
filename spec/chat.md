# chat 领域行为契约

> 本契约描述 chat 领域（`schemas/chat.ts`、`apis/chat.ts`、`services/chat.ts`、`stores/chat.ts`、`pages/chat/`）对外暴露的确定性行为。
> 决策依据见 [decisions/001-chat-page-ai-components.md](../decisions/001-chat-page-ai-components.md)。
> 接口为**假设接口**：会话/消息类走 RESTful，发送走 **SSE / `@ag-ui/client` 流式**（首版即上）。
> 真实后端落地时路径 / 包装若不同，仅改 `apis/`，本契约的行为语义不变。
>
> ⚠️ **流式实现占位**：发送的流式接入（ag-ui 事件订阅、事件 → Message 映射、中断/重连/错误恢复）强依赖 **ag-ui 协议与 Semi-UI Ai 组件的深度封装**，详细方案**另立独立 plan**。
> 本契约只约束流式的「行为语义」（增量更新占位消息、状态流转、中断后果），不规定具体事件解析实现。在 ag-ui plan 落地前，发送链路以「流式调用占位」存在。

## 模块职责

- **schemas/chat.ts**：chat 领域纯类型（角色、状态、消息、会话、请求 / 响应 DTO），无逻辑无副作用。
- **schemas/common.ts**：跨领域通用类型（统一响应包装 `ApiResponse<T>`）。
- **apis/base.ts**：axios 实例封装，统一 base URL、拦截器、错误规范化。
- **apis/chat.ts**：chat 接口路径声明，入参 / 返回引用 schemas。
- **services/chat.ts**：业务编排层，调用 apis 并做数据转换，错误 `throw new Error` 上抛。
- **stores/chat.ts**：Zustand 状态管理，持有列表 / 当前会话 / 消息 / 生成状态，暴露动作。
- **pages/chat/index.tsx**：组合 `AIChatDialogue` / `AIChatInput` / `List` 与 store，负责 domain → Semi Message 适配。

## 对外导出（契约标识符）

### schemas

- `ChatRole`（type：`'user' | 'assistant' | 'system'`）
- `ChatStatus`（type：`'queued' | 'in_progress' | 'incomplete' | 'completed' | 'failed' | 'cancelled'`）
- `ChatMessage`（interface：`id` / `role` / `content` / `status` / `createdAt` / `model?`）
- `Conversation`（interface：`id` / `title` / `createdAt` / `updatedAt` / `messageCount`）
- `SendMessageRequest`（interface：`conversationId` / `content`）
- 发送响应为 **ag-ui 事件流**（由 `@ag-ui/client` 类型描述，非领域 DTO）；流结束后的助手消息复用 `ChatMessage`
- `CreateConversationRequest`、`CreateConversationResponse`
- `ConversationListResponse`、`MessageListResponse`

### common

- `ApiResponse<T>`（interface：`code` / `message` / `data`）

### apis

- `chatApi.fetchConversationList()`
- `chatApi.fetchMessages(conversationId)`
- `chatApi.sendMessage(req)`（返回 ag-ui 事件流订阅句柄，具体由 ag-ui 支持 plan 定义）
- `chatApi.stopGenerate(conversationId)`
- `chatApi.createConversation(req)`
- `chatApi.deleteConversation(id)`

### services

- `chatService.listConversations()`
- `chatService.getMessages(conversationId)`
- `chatService.sendMessage(conversationId, content)`（订阅 ag-ui 事件流，通过回调增量上抛助手文本片段；具体订阅实现由 ag-ui 支持 plan 定义）
- `chatService.stopGeneration(conversationId)`
- `chatService.createConversation(title?)`
- `chatService.removeConversation(id)`

### stores

- `useChatStore`（Zustand hook），状态字段：`conversations` / `activeConversationId` / `messages` / `generating` / `loadingConversations` / `loadingMessages`；动作：`init` / `selectConversation` / `sendUserMessage` / `stopGenerate` / `createConversation` / `removeConversation`。

## 关键行为约定

### 数据与状态

- **MUST** 消息格式遵循 OpenAI Response 约定：`role` ∈ `user|assistant|system`，`status` ∈ `queued|in_progress|incomplete|completed|failed|cancelled`。
- **MUST** `ChatMessage.id` 在会话内唯一（字符串），用于 Semi `AIChatDialogue` 的列表 key 与受控更新。
- **MUST** store 为单一数据源（针对**业务侧**：会话列表 / 当前会话 / 持久化消息）。**流式运行中的消息状态归属见下条**。
- **流式消息归属（ADR-002 细化）**：当 chat 页面采用封装组件 `FAiChat`（`components/f-ai-chat/`，见 [spec/f-ai-chat.md](./f-ai-chat.md)）时，**MUST** 由该组件拥有 ag-ui 事件订阅与运行中的流式消息状态机（占位消息增量、`status` 流转、`generating`）；store 不再持有运行中消息的逐字副本，改为经组件 `onMessagesChange` 回调观测 / 落库。若 pages 不采用该组件，则保留「service 订阅 + store 增量」的手写路径（本契约下列条款对此路径仍有效）。
- **SHOULD** 发送消息流程（流式语义）：置 `generating=true` → 追加用户消息（`status=completed`）与助手占位消息（`status=in_progress`）→ 订阅 ag-ui 事件流，每收到增量片段即更新占位消息 `content`（逐字渲染）→ 流正常结束置 `status=completed`，异常置 `status=failed`，被停止置 `status=cancelled` → 复位 `generating=false`。
- **MUST NOT** `generating=true` 期间允许再次发起发送（前端禁用发送，`AIChatInput` 显示停止生成按钮）。

### 接口（假设）

- **MUST** 会话/消息类接口（列表 / 取消息 / 建删会话）经 `apis/base.ts` 统一 axios 实例，base URL 取 `import.meta.env.VITE_API_BASE_URL`（缺失时回退 `/api`）。
- **MUST** 响应统一解包：axios 响应拦截器剥离 `ApiResponse<T>`，业务层只拿 `data`；HTTP / 业务错误由拦截器规范化为 `Error`。
- **MUST NOT** services / stores 内重复 try-catch 网络错误（由 axios 层统一处理）；业务可捕获以做局部状态回滚（如发送失败回退占位消息）。
- **MUST** 发送接口 `POST /chat/conversations/:id/messages` 走 **SSE 流式**，返回 ag-ui 事件流（助手回复增量）；不返回单个 JSON 响应。
- **流式落点（ADR-002 细化）**：**推荐** chat 页面采用 `FAiChat` 组件（见 [spec/f-ai-chat.md](./f-ai-chat.md)），此时 ag-ui 事件订阅 / 映射 / 状态机归 `components/f-ai-chat/`，**不污染** schemas / services / stores；services 只负责构造 / 提供 `AbstractAgent`（或其配置）。若 pages 选择手写路径，则订阅落 `services/chat.ts`、增量落 `stores/chat.ts`。两种路径均 **MUST NOT** 污染 schemas。

### 页面 / 组件

- **MUST** 对话区用 `AIChatDialogue`（受控 `chats` + `roleConfig`），输入区用 `AIChatInput`（`onMessageSend` → `sendUserMessage`，`onStopGenerate` → `stopGenerate`，`generating` 绑定 store）。
- **MUST** domain `ChatMessage` → Semi `Message` 的适配只发生在 `pages/chat` 内，不污染 schemas / services / stores。
- **MUST** 历史区用 Semi `List` 渲染 `conversations`，点击项触发 `selectConversation` 并加载该会话消息。
- **SHOULD** 页面挂载时调用 `useChatStore.init()` 加载会话列表，并默认选中首个会话（若有）。
- **MUST NOT** `components/` 直接依赖 `services` / `stores`（数据由 pages 注入）。

## 边界条件

- **空状态**：无会话时，对话区显示空态、历史区空、输入区可用（发送即新建会话）；无消息时对话区空态。
- **会话切换**：切换 `activeConversationId` 时 **MUST** 清空旧消息并加载新会话消息，加载中用 `loadingMessages` 控制骨架 / Spin。
- **删除会话**：删除当前激活会话后 **MUST** 重新选定激活项（首个或进入空态）。
- **停止生成**：`stopGenerate` 调用 `POST /chat/conversations/:id/stop` 并中断前端事件流订阅，**MUST** 复位 `generating` 并把占位助手消息置 `status=cancelled`（已收到的增量内容保留）；中断 / 重连 / 错误恢复的具体机制由 ag-ui 支持 plan 定义。
- **流式过程中的异常**：事件流错误或网络中断 **MUST** 将占位消息置 `status=failed` 并复位 `generating`，不残留 `in_progress`。
- **类型收窄**：禁止 `as any` / `as unknown as` / `@ts-ignore`；需收窄用类型守卫。

## 未覆盖（留待后续）

- ag-ui 流式的**具体接入实现**（事件协议适配、订阅封装、中断/重连/错误恢复、与 Semi Ai 组件的深度协同）——**另立独立 plan**，本契约只约束其行为语义。
- 富文本附件（图片 / 文件）上传与会话内 `ContentItem[]` 结构化内容（首版 `content` 为纯文本）。
- 消息反馈（点赞 / 点踩 / 复制 / 删除 / 重置）回调的业务落地。
