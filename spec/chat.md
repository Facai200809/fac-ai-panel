# chat 领域行为契约

> 本契约描述 chat 领域（`schemas/chat.ts`、`schemas/common.ts`、`apis/base.ts`、`apis/chat.ts`、`apis/conversation.ts`、`apis/message.ts`、`services/chat.ts`、`stores/chat.ts`、`pages/chat/`）对外暴露的确定性行为。
> 决策依据见 [decisions/001-chat-page-ai-components.md](../decisions/001-chat-page-ai-components.md)、[decisions/002-semi-agui-chat-wrapper.md](../decisions/002-semi-agui-chat-wrapper.md)、[decisions/003-real-backend-contract-adaptation.md](../decisions/003-real-backend-contract-adaptation.md)、[decisions/004-user-authentication-jwt.md](../decisions/004-user-authentication-jwt.md)、[decisions/005-ask-user-interrupt-resume.md](../decisions/005-ask-user-interrupt-resume.md)。
> 接口对齐真实后端 openapi（`docs/external/openapi.yaml`）：会话类走 RESTful（裸返回，无 `ApiResponse` 包装），发送走 `POST /chat` 的 **SSE / `@ag-ui/client` 流式**。
>
> 📌 **流式实现已由 `FAiChat` 封装组件收敛**（[ADR-002](../decisions/002-semi-agui-chat-wrapper.md) / [spec/f-ai-chat.md](./f-ai-chat.md)）：ag-ui 事件订阅、事件 → Message 映射、流式状态机归 `components/f-ai-chat/`。
> chat 页面 **MUST** 采用 `FAiChat` 组件，pages 只负责构造 `AbstractAgent`（含鉴权 token，见 [ADR-004](../decisions/004-user-authentication-jwt.md)）+ 注入 `roleConfig` + 适配历史消息为 `initialMessages`；store 持有会话列表 / 当前会话 / 历史消息，不持有运行中逐字副本。

## 模块职责

- **schemas/chat.ts**：chat 领域纯类型（角色、状态、消息、会话、请求 DTO），无逻辑无副作用；字段命名遵循后端 `snake_case` 约定。
- **schemas/common.ts**：跨领域通用类型（分页结果 `PaginatedResult<T>`）。
- **apis/base.ts**：axios 实例封装，统一 base URL（默认同源 `/api`，dev 时经 Vite proxy 转发到 `http://localhost:8080`，生产由反代转发）、请求拦截器注入 JWT token、响应拦截器规范化 HTTP 错误、401 触发登出跳登录。
- **apis/conversation.ts**：会话接口路径声明（列表 / 创建 / 查单条），入参 / 返回引用 schemas。
- **apis/message.ts**：消息接口路径声明（列表（分页，可按 `conversation_id` 过滤）/ 查单条），入参 / 返回引用 schemas。
- **apis/chat.ts**：流式发送端点 URL 构造（`POST /chat`），供 `HttpAgent` 直接 fetch+SSE 消费；不经 axios。
- **services/chat.ts**：业务编排层，调用 apis 做会话列表 / 创建 / 历史消息查询，并构造 / 提供 `AbstractAgent`（封装 ag-ui 流式端点 + 鉴权 token）；错误 `throw new Error` 上抛。
- **stores/chat.ts**：Zustand 状态管理，持有会话列表 / 当前会话 / 历史消息 / loading 标志，暴露动作；**不持有**运行中流式状态（归 `FAiChat` 组件）。
- **pages/chat/index.tsx**：采用 `FAiChat` 封装组件（见 [spec/f-ai-chat.md](./f-ai-chat.md)），负责构造 `AbstractAgent`（从 auth-store 取 token 注入）+ 适配历史消息（`MessageRecord` → Semi `Message`）注入 `initialMessages`；历史区用 Semi `List` 渲染会话切换。

## 对外导出（契约标识符）

### schemas

- `ChatRole`（type：`'user' | 'assistant' | 'system'`）
- `ChatStatus`（type：`'queued' | 'in_progress' | 'incomplete' | 'completed' | 'failed' | 'cancelled'`）
- `ChatMessage`（interface：`id` / `role` / `content` / `status` / `created_at` / `model?`）—— 流式消息（纯文本 `content: string`），由 `FAiChat` 组件维护
- `ContentBlock`（type：判别联合 `TextBlock`（`{ type: 'text'; text }`）/ `ToolUseBlock`（`{ type: 'tool_use'; id; name; input }`）/ `ToolResultBlock`（`{ type: 'tool_result'; tool_use_id; content; is_error }`））—— ag-ui / Claude content block 结构
- `MessageRecord`（interface：`id` / `tenant_id` / `conversation_id` / `role` / `content: ContentBlock[]` / `created_at` / `updated_at` / `batch?` / `token_count?` / `turn?`）—— 后端历史消息（`content` 为结构化数组，区别于流式 `ChatMessage`）
- `Conversation`（interface：`id` / `tenant_id` / `user_id` / `title` / `model` / `status: ConversationStatus` / `max_turns` / `max_cost_usd` / `total_turns` / `total_cost_usd` / `created_at` / `updated_at` / `system_prompt?`）—— 对齐后端 openapi `Conversation` schema
- `ConversationStatus`（type：`'active' | 'running' | 'completed' | 'budget_exhausted' | 'waiting' | 'failed' | 'stopped' | 'error'`）—— 会话生命周期状态（`waiting` = ask_user 中断待决策；`running` = agent 执行中；后端 source of truth，前端用于锁定输入框）
- `CreateConversationRequest`（interface：`title` / `model`（均必填）/ `system_prompt?`）
- 发送（流式）的请求体为 ag-ui `RunAgentInput`（含 `threadId`（= conversation_id）/ `messages` 等，由 `@ag-ui/client` 类型描述，非领域 DTO）；流结束后的助手消息复用 `ChatMessage`

### common

- `PaginatedResult<T>`（interface：`items` / `total` / `page` / `per_page` / `total_pages`）—— 后端裸分页结果，不经 `ApiResponse` 包装

### apis

- `conversationApi.fetchList(params?: FetchListParams)` → `PaginatedResult<Conversation>`（`FetchListParams`：`page?` / `per_page?` / `user_id?`）
- `conversationApi.fetchOne(id)` → `Conversation`
- `conversationApi.create(req: CreateConversationRequest)` → `Conversation`
- `messageApi.fetchList(params?: FetchListParams)` → `PaginatedResult<MessageRecord>`（`FetchListParams`：`page?` / `per_page?` / `conversation_id?`；按 `conversation_id` 过滤查询会话历史消息）
- `messageApi.fetchOne(id)` → `MessageRecord`
- `chatApi.chatStreamUrl()`（返回 `${API_BASE_URL}/chat` 流式端点完整 URL，供 `HttpAgent` 直接 fetch+SSE 消费；不经 axios）
- 路径常量 `CONVERSATION_PATHS`（`list` / `create` / `one(id)`）、`MESSAGE_PATHS`（`list` / `one(id)`）、`CHAT_PATHS`（`chat`）随各 api 导出，集中声明后端路径

> 已移除（后端无对应接口）：`fetchMessages` / `messagesStreamUrl(conversationId)` / `stopGenerate` / `deleteConversation`。

### services

- `chatService.listConversations(params?: ListConversationsParams)`（`ListConversationsParams`：`page?` / `per_page?`；缺省 page=1、per_page=50；返回 `PaginatedResult<Conversation>`，首屏取首页）
- `chatService.createConversation(req?: Partial<CreateConversationRequest>)`（`title` / `model` 缺省时由 service 补默认：title=`新会话 <时间戳>`、model=`DEFAULT_MODEL`（`gpt-4o-mini`，随 service 导出）；后端仍要求 title+model 必填，service 层保证满足；返回 `Conversation`）
- `chatService.getConversation(id)`（返回 `Conversation`）
- `chatService.listMessages(conversationId)`（返回 `PaginatedResult<MessageRecord>`，page=1 / per_page=100，取首页覆盖常规对话长度）
- `chatService.createAgent(conversationId, token)`（构造并返回 `AbstractAgent`，其 `runAgent` 封装 `POST /chat` 的 ag-ui 事件流订阅；`token` 由 pages 从 auth-store 注入，经 `HttpAgent` headers 带 `Authorization: Bearer <token>`；事件解析由 `FAiChat` 组件消费）

> 已移除（后端无对应接口）：`getMessages` / `stopGeneration` / `removeConversation`。

### stores

- `useChatStore`（Zustand hook），状态字段：`conversations` / `activeConversationId` / `loadingConversations` / `messages`（`MessageRecord[]`）/ `loadingMessages`；动作：`loadConversations` / `selectConversation` / `createConversation`。
  - `selectConversation` 为异步：切 `activeConversationId` + 经 `chatService.listMessages` 加载该会话历史消息（防竞态：仅在 `activeConversationId` 未变时写入）。
  - `loadConversations` 默认选中首个会话后联动加载其历史消息。
  - `createConversation` 创建后 `messages=[]`（新会话无历史）。
  - **不含** `generating` / `sendUserMessage` / `stopGenerate`（运行中流式状态归 `FAiChat` 组件）。
  - **不含** `removeConversation`（后端无删除接口）。

## 关键行为约定

### 数据与状态

- **MUST** 消息格式遵循 OpenAI Response 约定：`role` ∈ `user|assistant|system`，`status` ∈ `queued|in_progress|incomplete|completed|failed|cancelled`。
- **MUST** `ChatMessage.id` 在会话内唯一（字符串），用于 Semi `AIChatDialogue` 的列表 key 与受控更新。
- **MUST** store 为单一数据源（针对**业务侧**：会话列表 / 当前会话 / 历史消息）。
- **MUST** 领域 DTO 字段使用后端 `snake_case` 命名（`created_at` / `user_id` / `max_turns` …），**不在** apis 层做 snake ↔ camel 映射；前端函数 / 变量 / 组件 props 仍用 `camelCase`。
- **历史消息加载**：切换会话时 store **MUST** 经 `chatService.listMessages(id)` 加载 `MessageRecord[]`，pages 适配为 Semi `Message[]` 后注入 `FAiChat` 的 `initialMessages`。适配规则（`adaptMessages`）：
  - **role 映射**：`human/user → user`；`ai/assistant/tool → assistant`（tool 按 assistant 处理，避免 Semi roleConfig 缺失报 avatar 错误）；`system` 跳过。
  - **batch 聚合**：同一 `batch` 内的 assistant/tool 记录 **MUST** 合并为一条 Semi `Message`（`content: ContentItem[]`），使每个 batch（= 一次 user_input 轮次）的 AI 头像 / 名字只出现一次。
  - **ContentBlock → ContentItem 映射**：`text → { type:'message', content:[{ type:'output_text', text }] }`；`tool_use → { type:'tool_call', id, name, args }`，同 batch 内聚合为一个 `{ type:'tool_call_group', children }`（**例外**：`tool_use{name='ask_user'}` 映射为 `{ type:'ask_user', id, call_id, args }`，由 `FAiChat` 的 `renderDialogueContentItem` 分流到 AskUserCard 渲染，见 [spec/f-ai-chat.md](./f-ai-chat.md) §中断交互）；`tool_result → 经 `tool_use_id` **跨 batch** 匹配对应 tool_use 项附加 `result` 字段（tool_result 与 tool_use 可能跨 batch，如 ask_user 的 tool_use 在 batch N、用户回答的 tool_result 在 batch N+1）。
  - **content 展示顺序**：batch 冲刷时按 `reasoning → tool_call_group → ask_user → message` 稳定排序（与运行时流式通道一致，见 [spec/f-ai-chat.md](./f-ai-chat.md) §事件适配）。
  - user 消息保持独立 Semi `Message`（`content: string`，纯文本拼接）。
- **流式消息归属（ADR-002 落地）**：chat 页面 **MUST** 采用 `FAiChat` 封装组件（`components/f-ai-chat/`，见 [spec/f-ai-chat.md](./f-ai-chat.md)），由该组件拥有 ag-ui 事件订阅与运行中的流式消息状态机（占位消息增量、`status` 流转、`generating`）。store 持有历史消息（`MessageRecord[]`），但**不持有**运行中消息的逐字副本。
- **SHOULD** 发送消息流程（由 `FAiChat` 组件内部驱动）：置 `generating=true` → 追加用户消息（`status=completed`）与助手占位消息（`status=in_progress`）→ 经 `agent.runAgent` 订阅 ag-ui 事件流，每收到增量片段即更新占位消息 `content`（逐字渲染）→ 流正常结束置 `status=completed`，异常置 `status=failed`，被停止置 `status=cancelled` → 复位 `generating=false`。
- **MUST NOT** `generating=true` 或 `runState='waiting'` 期间允许再次发起普通发送（由 `FAiChat` 组件内部防重入，`AIChatInput` 显示停止生成按钮 / 禁用态）；`waiting` 态的答案只能经 ask_user 卡片提交（走 resume，见 [spec/f-ai-chat.md](./f-ai-chat.md) §中断交互）。

### 接口（对齐真实后端 openapi）

- **MUST** 会话类接口（列表 / 创建 / 查单条）经 `apis/base.ts` 统一 axios 实例，base URL 取 `import.meta.env.VITE_API_BASE_URL`（缺失时回退同源 `/api`，dev 时经 Vite proxy 转发到 `http://localhost:8080`）。
- **MUST** 响应**裸返回**业务数据（后端无 `ApiResponse<T>` 包装）；列表接口返回 `PaginatedResult<Conversation>`，单条 / 创建返回 `Conversation`。axios 响应拦截器**不**做 `{ code; message; data }` 解包，仅规范化 HTTP 错误（`4xx/5xx` → `Error`）。
- **MUST** 数据边界做 `Array.isArray` / 结构守卫（防 SPA fallback 的 HTML / 非预期类型导致 `.map` 崩溃）。
- **MUST NOT** services / stores 内重复 try-catch 网络错误（由 axios 层统一处理）。
- **MUST** 发送接口走 `POST /chat` 的 **SSE 流式**，返回 ag-ui 事件流（助手回复增量）；`threadId` 在请求体（`RunAgentInput.threadId`），取 `Conversation.id`（十进制字符串）；路径**不**含 conversationId。
- **MUST** `POST /chat` 支持两种 job 模式（由请求体是否含 `resume` 字段区分）：**run 模式**（无 `resume`，`messages` 取末条 user 消息，发起正常对话）；**resume 模式**（带 `resume: ResumeEntry[]`，`messages` 可为空，恢复 ask_user 中断）。`Conversation.status` 为 `running` / `waiting` 时后端 422 拦截非法请求（`running` 拒绝任何请求，`waiting` 仅放行 resume）。
- **MUST** 流式请求（`HttpAgent`）带 `Authorization: Bearer <token>` 鉴权（token 由 pages 从 auth-store 取，注入 `chatService.createAgent(conversationId, token)`）。
- **MUST NOT** services 直接读 auth-store（保持 services 无状态、可单测）；token 由调用方（pages）注入。
- **流式落点（ADR-002 落地）**：chat 页面 **MUST** 采用 `FAiChat` 组件（见 [spec/f-ai-chat.md](./f-ai-chat.md)），ag-ui 事件订阅 / 映射 / 状态机归 `components/f-ai-chat/`，**不污染** schemas / services / stores；services 只负责构造 / 提供 `AbstractAgent`（封装 SSE 端点 + 鉴权）。

### 鉴权（ADR-004 落地）

- **MUST** 所有受保护接口（会话类 + 流式）经 axios 请求拦截器自动注入 `Authorization: Bearer <token>`（token 取自 `localStorage`，详见 [spec/auth.md](./auth.md)）。
- **MUST** HTTP 401 触发登出（清 `localStorage` token / user）并跳转 `/login`（详见 [spec/auth.md](./auth.md)）。
- **MUST** 流式鉴权独立处理（HttpAgent 不走 axios）：pages 从 auth-store 取 token，经 `chatService.createAgent(conversationId, token)` 注入 `HttpAgent` headers。

### 页面 / 组件

- **MUST** 对话区与输入区由 `FAiChat` 封装组件统一承载（见 [spec/f-ai-chat.md](./f-ai-chat.md)）：pages 注入 `agent`（`AbstractAgent`，含鉴权）、`initialMessages`（适配后的历史消息）；`AIChatDialogue` 的 `chats` / `generating` 与 `AIChatInput` 的 `onMessageSend` / `onStopGenerate` 由组件内部驱动，pages 不再直连。
- **MUST** pages 传入 `onError` 回调，用 Semi `Toast.error` 展示 run 失败 / `AGUIError` 错误，**不得**静默吞错。
- **MUST** pages 读取 `Conversation.status` 驱动输入框锁定：`running` / `waiting` 态锁定输入框（经 `FAiChat` 的 `runState` 或受控态传递）；`waiting` 态额外提示中断待决策（见 [spec/f-ai-chat.md](./f-ai-chat.md) §中断交互）。
- **MUST** 历史区用 Semi `List` 渲染 `conversations`，点击项触发 `selectConversation`（异步：切换 `activeConversationId` + 加载该会话历史消息）。
- **MUST** `loadingMessages=true` 时不渲染 `FAiChat`（显示 `Spin`），数据就绪后挂载 `FAiChat`（`key={activeConversationId}` 重挂载，`initialMessages` 在首次挂载同步生效）。
- **SHOULD** 页面挂载时调用 `useChatStore.loadConversations()` 加载会话列表，并默认选中首个会话（若有，联动加载其历史消息）。
- **MUST NOT** `components/` 直接依赖 `services` / `stores`（数据由 pages 注入）。

## 边界条件

- **空状态**：无会话时，对话区显示空态、历史区空、输入区可用；`createConversation` 后切换到新会话即可输入。
- **会话切换**：切换 `activeConversationId` 时 **MUST** 经 `chatService.listMessages` 加载历史消息，经 pages 适配注入 `FAiChat` 的 `initialMessages`；新会话（`createConversation`）`messages=[]`（从空白开始）。agent run 时后端按 `threadId`（= conversation_id）重建上下文（后端 source of truth）。
- **停止生成**：由 `FAiChat` 组件 `onStopGenerate` 调 `agent.abortRun()` 前端中断当前 run（fetch 中断）；**MUST** 复位 `generating` 并把占位助手消息置 `status=cancelled`（已收到的增量内容保留）。后端本批**无**独立 stop 接口。
- **中断态（waiting）**：ask_user 工具触发后 `Conversation.status='waiting'`，`FAiChat` 进入 `runState='waiting'`；**MUST** 锁定输入框。ask_user 问答卡片统一为 `AskUserMessage`（见 [spec/f-ai-chat.md](./f-ai-chat.md) §中断交互）：通道一由 `adaptMessages` 从历史 `tool_use{name='ask_user'}` + 跨 batch 配对的 `tool_result` 映射（有 result = disabled，无 result = 可交互）；通道二由 `RUN_FINISHED{interrupt}` 映射（无 result），后续 `TOOL_CALL_RESULT` 事件回填 result。卡片 UI 只看 result 有无。用户提交经 resume 恢复 run。
- **流式过程中的异常**：由 `FAiChat` 组件捕获事件流错误，**MUST** 将占位消息置 `status=failed` 并复位 `generating`，经 `onError` 上抛，不残留 `in_progress`。
- **token 失效**：axios 401 → 登出跳登录；agent run 中途 token 失效由 ag-ui 错误事件处理（`FAiChat` 内部 `status=failed`）。
- **类型收窄**：禁止 `as any` / `as unknown as` / `@ts-ignore`；需收窄用类型守卫。

## 未覆盖（留待后续）

- **删除会话 / 会话管理**：后端本批无 DELETE 接口；待后端补充。
- **消息分页加载（更多历史）**：当前只取首页（per_page=100）；待后端确认游标分页协议后接入"加载更多"。
- **分页扩展**：当前首屏取首页；「加载更多 / 无限滚动」留待真实使用反馈。
- **模型选择 UI**：当前 `createConversation` 由 service 给默认 model；待接入模型选择 UI 后由调用方显式传入。
- ag-ui 流式接入的**具体实现**（事件协议适配、订阅封装、中断/错误恢复、与 Semi Ai 组件的深度协同）已由 `FAiChat` 封装组件落地（见 [spec/f-ai-chat.md](./f-ai-chat.md)）。
- 富文本附件（图片 / 文件）上传与会话内 `ContentItem[]` 结构化内容（首版 `content` 为纯文本）。
- 消息反馈（点赞 / 点踩 / 复制 / 删除 / 重置）回调的业务落地。

| 标识符 | 描述 |
|-------|------|
| `AdaptedContentItem` | Semi ContentItem 宽松类型（`type` / `call_id` / `name` / `input` / `result` + ask_user 专用 `id` / `args`） |
| `AdaptedMessage` | adaptMessages 输出（`id` / `role` / `content` / `status` / `createdAt`） |