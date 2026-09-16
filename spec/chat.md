# chat 领域行为契约

> 本契约描述 chat 领域（`schemas/chat.ts`、`schemas/common.ts`、`apis/base.ts`、`apis/chat.ts`、`apis/conversation.ts`、`apis/message.ts`、`services/chat.ts`、`stores/chat.ts`、`pages/chat/`）对外暴露的确定性行为。
> 决策依据见 [decisions/001-chat-page-ai-components.md](../decisions/001-chat-page-ai-components.md)、[decisions/002-semi-agui-chat-wrapper.md](../decisions/002-semi-agui-chat-wrapper.md)、[decisions/003-real-backend-contract-adaptation.md](../decisions/003-real-backend-contract-adaptation.md)、[decisions/004-user-authentication-jwt.md](../decisions/004-user-authentication-jwt.md)、[decisions/005-ask-user-interrupt-resume.md](../decisions/005-ask-user-interrupt-resume.md)、[decisions/006-chat-transport-split.md](../decisions/006-chat-transport-split.md)。
> 接口对齐真实后端 openapi（`docs/external/openapi.yaml`）：会话类走 RESTful（裸返回，无 `ApiResponse` 包装）；chat 走**两段式传输**（[ADR-006](../decisions/006-chat-transport-split.md)）：`POST /chat` 仅发送（受理 JSON），事件经 `GET /chat/stream?conversation_id=xxx` SSE 通道，`POST /chat/stop` 协作式停止。
>
> 📌 **流式实现已由** **`FAiChat`** **封装组件收敛**（[ADR-002](../decisions/002-semi-agui-chat-wrapper.md) / [spec/f-ai-chat.md](./f-ai-chat.md)）：ag-ui 事件订阅、事件 → Message 映射、流式状态机归 `components/f-ai-chat/`。
> chat 页面 **MUST** 采用 `FAiChat` 组件，pages 只负责构造 `ChatAgentSurface`（自建 `ChatAgent`，含鉴权 token，见 [ADR-004](../decisions/004-user-authentication-jwt.md)）+ 注入 `roleConfig` + 适配历史消息为 `initialMessages`；store 持有会话列表 / 当前会话 / 历史消息，不持有运行中逐字副本。

## 模块职责

- **schemas/chat.ts**：chat 领域纯类型（角色、状态、消息、会话、请求 DTO），无逻辑无副作用；字段命名遵循后端 `snake_case` 约定。

- **schemas/common.ts**：跨领域通用类型（分页结果 `PaginatedResult<T>`）。

- **apis/base.ts**：axios 实例封装，统一 base URL（默认同源 `/api`，dev 时经 Vite proxy 转发到 `http://localhost:8080`，生产由反代转发）、请求拦截器注入 JWT token、响应拦截器规范化 HTTP 错误、401 触发登出跳登录。

- **apis/conversation.ts**：会话接口路径声明（列表 / 创建 / 查单条），入参 / 返回引用 schemas。

- **apis/message.ts**：消息接口路径声明（列表（分页，可按 `conversation_id` 过滤）/ 查单条），入参 / 返回引用 schemas。

- **apis/upload.ts**：用户文件上传接口（`POST /upload/{conversation_id}`），multipart form-data 传单文件，返回 `UploadFileResponse{filename,path,size}`；经 axios（Bearer 鉴权）。

- **apis/chat.ts**：两段式传输端点 URL 构造（`POST /chat` 发送 / `GET /chat/stream` 事件通道 / `POST /chat/stop` 停止），供 `ChatAgent` 直接 fetch 消费；不经 axios。

- **services/chat.ts**：业务编排层，调用 apis 做会话列表 / 创建 / 历史消息查询，并构造 / 提供 `ChatAgentSurface`（自建 `ChatAgent`：两段式传输 + 鉴权 token，threadId 可空 = 草稿态）；错误 `throw new Error` 上抛。

- **stores/chat.ts**：Zustand 状态管理，持有会话列表 / 当前会话 / 历史消息 / loading 标志，暴露动作（含草稿态 `createConversation` / `registerConversation` / `refreshMessages`）；**不持有**运行中流式状态（归 `FAiChat` 组件）。

- **pages/chat/index.tsx**：采用 `FAiChat` 封装组件（见 [spec/f-ai-chat.md](./f-ai-chat.md)），负责构造 `ChatAgent`（从 auth-store 取 token 注入，`conversationId` 可空 = 草稿态，ADR-014：agent 稳定实例 + attach 切换；登录名注入 `roleConfig`）+ 适配历史消息（`MessageRecord` → Semi `Message`）注入 `initialMessages`；历史区用 Semi `List` 渲染会话切换。

## 对外导出（契约标识符）

### schemas

- `ChatRole`（type：`'user' | 'assistant' | 'system'`）

- `ChatStatus`（type：`'queued' | 'in_progress' | 'incomplete' | 'completed' | 'failed' | 'cancelled'`）

- `ChatMessage`（interface：`id` / `role` / `content` / `status` / `created_at` / `model?`）—— 流式消息（纯文本 `content: string`），由 `FAiChat` 组件维护

- `ContentBlock`（type：判别联合 `TextBlock`（`{ type: 'text'; text }`）/ `FileBlock`（`{ type: 'file'; path }`，用户上传文件引用，path 为 workspace 相对路径）/ `ToolUseBlock`（`{ type: 'tool_use'; id; name; input }`）/ `ToolResultBlock`（`{ type: 'tool_result'; tool_use_id; content; is_error }`））—— ag-ui / Claude content block 结构；`FileBlock` 用于 chat 消息携带用户文件（先经 `POST /upload` 拿 path，再放入 file 块）

- `MessageRecord`（interface：`id` / `tenant_id` / `conversation_id` / `role` / `content: ContentBlock[]` / `created_at` / `updated_at` / `batch?` / `token_count?` / `turn?`）—— 后端历史消息（`content` 为结构化数组，区别于流式 `ChatMessage`）

- `Conversation`（interface：`id` / `tenant_id` / `user_id` / `title` / `model_id` / `agent_id?` / `status: ConversationStatus` / `max_turns` / `max_cost_usd` / `total_turns` / `total_cost_usd` / `created_at` / `updated_at` / `system_prompt?` / `artifacts?`）—— 对齐后端 openapi `Conversation` schema；`agent_id` 为绑定 agent 定义 ID（ADR-032 决策 1：每个对话绑定一次；缺省 / 空 = 未绑定，走现状装配）

- `ConversationStatus`（type：`'active' | 'running' | 'completed' | 'budget_exhausted' | 'waiting' | 'stopped'`）—— 会话生命周期状态（`active`=初始；`running`=agent 执行中；`waiting`=ask\_user 待决策；`stopped`=协作式停止终态；后端 source of truth，前端用于锁定输入框与列表状态图标）

- `CreateConversationRequest`（interface：`title`（必填）/ `model_id?`（可空，openapi 允许 None = 后端 is\_default 兜底）/ `agent_id?` / `system_prompt?`）—— `agent_id` 为绑定 agent 定义 ID（ADR-032 决策 1；缺省不传 = 未绑定，走现状装配）

- `ChatAcceptResponse`（interface：`conversationId` / `jobId` / `status`（恒 `'accepted'`）/ `jobType`（`'run' | 'resume'`））—— `POST /chat` 受理响应（两段式，ADR-006）

- `ChatStopInput`（interface：`threadId`）—— `POST /chat/stop` 请求体

- `ChatStopResponse`（interface：`status`（`'accepted' | 'waiting_hint' | 'noop'`）/ `message`）—— `POST /chat/stop` 响应（幂等恒 200）

- `UploadFileResponse`（interface：`filename` / `path` / `size`）—— `POST /upload/{conversation_id}` 响应；`path` 为会话工作空间相对路径（如 `uploads/report.md`），前端放入 chat 消息的 `file` 块供 AI `read_file` 读取

- 发送的请求体为**自建** **`RunAgentInput`**（`schemas/agent` 描述结构与字段，ADR-006 §2 修订：类型自建、不依赖 `@ag-ui/core`）；含 `threadId`（= conversation\_id）/ `messages` 等，非领域 DTO；事件经 `GET /chat/stream` SSE 通道订阅；流结束后的助手消息复用 `ChatMessage`

### common

- `PaginatedResult<T>`（interface：`items` / `total` / `page` / `per_page` / `total_pages`）—— 后端裸分页结果，不经 `ApiResponse` 包装

### apis

- `conversationApi.fetchList(params?: FetchListParams)` → `PaginatedResult<Conversation>`（`FetchListParams`：`page?` / `per_page?` / `user_id?`）

- `conversationApi.fetchOne(id)` → `Conversation`

- `conversationApi.create(req: CreateConversationRequest)` → `Conversation`

- `messageApi.fetchList(params?: FetchListParams)` → `PaginatedResult<MessageRecord>`（`FetchListParams`：`page?` / `per_page?` / `conversation_id?`；按 `conversation_id` 过滤查询会话历史消息）

- `messageApi.fetchOne(id)` → `MessageRecord`

- `uploadApi.upload(conversationId, file)` → `UploadFileResponse`（`POST /upload/{conversation_id}`，multipart form-data 单文件 `file`；经 axios，Bearer 鉴权；`path` 为 workspace 相对路径，用于 chat 消息 `file` 块）

- `chatApi.chatRunUrl()`（返回 `${API_BASE_URL}/chat` 发送端点 URL，供 `ChatAgent` POST run/resume，不经 axios）

- `chatApi.chatStreamUrl(conversationId)`（返回 `${API_BASE_URL}/chat/stream?conversation_id=<id>` SSE 通道 URL；`conversation_id` **必填**、URL 编码）

- `chatApi.chatStopUrl()`（返回 `${API_BASE_URL}/chat/stop` 停止端点 URL，供 `ChatAgent.abortRun`）

- 路径常量 `CONVERSATION_PATHS`（`list` / `create` / `one(id)`）、`MESSAGE_PATHS`（`list` / `one(id)`）、`UPLOAD_PATHS`（`upload(id)` → `/upload/{id}`）、`CHAT_PATHS`（`chat` / `stream` / `stop` / `health`）随各 api 导出，集中声明后端路径

> 已移除（后端无对应接口）：`fetchMessages` / `messagesStreamUrl(conversationId)` / `stopGenerate` / `deleteConversation`。

### services

- `chatService.listConversations(params?: ListConversationsParams)`（`ListConversationsParams`：`page?` / `per_page?`；缺省 page=1、per\_page=50；返回 `PaginatedResult<Conversation>`，首屏取首页）

- `chatService.createConversation(req?: Partial<CreateConversationRequest>)`（title 缺省时补默认 `新会话 <时间戳>`；`model_id` 可空、仅显式传入才注入（openapi `CreateConversationRequest.model_id` 可空，None = 后端 is\_default 兜底；前端不再塞虚拟测试模型）；`req.agent_id` 可选透传绑定 agent（ADR-032 决策 1，仅显式传入才注入）；返回 `Conversation`）

- `chatService.getConversation(id)`（返回 `Conversation`）

- `chatService.listMessages(conversationId)`（返回 `PaginatedResult<MessageRecord>`，page=1 / per\_page=100，取首页覆盖常规对话长度）

- `chatService.uploadConversationFile(conversationId, file)`（转调 `uploadApi.upload`，返回 `{ filename, path, size }`；`path` 供 chat 消息 `file` 块引用；上传失败 `throw new Error` 上抛）

- `chatService.createAgent(conversationId: string | null, token, options?: CreateAgentOptions)`（构造并返回 `ChatAgentSurface`（自建 `ChatAgent`，两段式传输：POST 发送 + GET SSE 通道）；`conversationId` **可空 = 草稿态**——首条消息发送时 agent 内部惰性建会话（复用 `createConversation` 默认 title），成功后回调 `options.onConversationCreated(conv)`；`options.model_id?`（ADR-011 §5）为选中的 model\_id、`options.agent_id?`（ADR-032）为选中的 agent\_id，惰性建会话时分别作为 `createConversation.model_id` / `.agent_id`（`model_id` 未选则不传、后端 is\_default 兜底；`agent_id` 未选不绑定，各仅显式传入才注入），`ChatAgent` 侧零感知 model\_id / agent\_id；`token` 由 pages 从 auth-store 注入，经 agent fetch headers 带 `Authorization: Bearer <token>`；事件分发由 `FAiChat` 组件消费；`@ag-ui/client` 运行时依赖已移除（ADR-006 决策 3））

> 已移除（后端无对应接口）：`getMessages` / `stopGeneration` / `removeConversation`。

### stores

- `useChatStore`（Zustand hook），状态字段：`conversations` / `activeConversationId`（列表高亮）/ `chatKey`（对话区挂载会话，null = 草稿态）/ `loadingConversations` / `messages`（`MessageRecord[]`）/ `loadingMessages` / `selectedArtifactPath`（当前选中产物路径，可空）/ `showArtifactPreview`（产物详情 SideSheet 是否显示，bool）；动作：`loadConversations` / `selectConversation` / `createConversation`（草稿）/ `registerConversation` / `refreshMessages` / `openArtifactPreview` / `closeArtifactPreview`。

  - `selectConversation` 为异步：切 `activeConversationId` + `chatKey`，经 `chatService.listMessages` 加载该会话历史消息（防竞态：仅在 `activeConversationId` 未变时写入）。

  - `loadConversations` 默认选中首个会话后联动加载其历史消息（`chatKey` 同步为首个会话；无会话则两者均 null）。

  - `createConversation` 为**本地草稿态**：置 `activeConversationId=null` / `chatKey=null` / `messages=[]`，**零后端调用**（ADR-006 决策 1：点新建不打后端，真实创建推迟到首条消息）。

  - `registerConversation(conv)`：列表前置 + `activeConversationId=conv.id`（高亮），`chatKey` **保持不变**（对话区不重挂载，保住首轮流式展示）。

  - `refreshMessages(conversationId)`：run 终态后拉取该会话历史（补充决策 4，page=1 / per\_page=100），防竞态守卫同 `selectConversation`，**不置** `loadingMessages`（避免终态闪烁）。

  - `openArtifactPreview(path)`：置 `selectedArtifactPath=path` + `showArtifactPreview=true`（全局单一驱动 SideSheet 显隐与内容，ADR-012 决策 3）；`closeArtifactPreview()`：仅置 `showArtifactPreview=false`（保留路径供重开）。

  - **MUST** 会话切换 / 新建草稿 / 删除当前会话时**重置**产物预览状态（`selectedArtifactPath=null` + `showArtifactPreview=false`），避免 SideSheet 残留过期产物（ADR-012 负面后果缓解）。

  - **不含** `generating` / `sendUserMessage` / `stopGenerate`（运行中流式状态归 `FAiChat` 组件）。

  - **不含** `removeConversation`（后端无删除接口）。

## 关键行为约定

### 数据与状态

- **MUST** 消息格式遵循 OpenAI Response 约定：`role` ∈ `user|assistant|system`，`status` ∈ `queued|in_progress|incomplete|completed|failed|cancelled`。

- **MUST** `ChatMessage.id` 在会话内唯一（字符串），用于 Semi `AIChatDialogue` 的列表 key 与受控更新。

- **MUST** store 为单一数据源（针对**业务侧**：会话列表 / 当前会话 / 历史消息）。

- **MUST** 领域 DTO 字段使用后端 `snake_case` 命名（`created_at` / `user_id` / `max_turns` …），**不在** apis 层做 snake ↔ camel 映射；前端函数 / 变量 / 组件 props 仍用 `camelCase`。

- **历史消息加载**：切换会话时 store **MUST** 经 `chatService.listMessages(id)` 加载 `MessageRecord[]`，pages 适配为 Semi `Message[]` 后注入 `FAiChat` 的 `initialMessages`。适配规则（`adaptMessages`）：

  - **时序归并**：适配前 **MUST 先按** **`created_at`** **升序稳定排序** `MessageRecord[]` 再聚合（后端 `/api/message/list` 返回顺序不保证与时序一致——实测同 batch 内 assistant 终稿 `text` 是 `created_at` 最新却排在数组最前；不排序会先按错序 flush 出「AI 先回复 → 用户才问」的割裂展示）；同一 `created_at` 保持原相对顺序。

  - **role 映射**：`human/user → user`；`ai/assistant/tool → assistant`（tool 按 assistant 处理，避免 Semi roleConfig 缺失报 avatar 错误）；`system` 跳过。

  - **batch 聚合**：同一 `batch` 内的 assistant/tool 记录 **MUST** 合并为一条 Semi `Message`（`content: ContentItem[]`），使每个 batch（= 一次 user\_input 轮次）的 AI 头像 / 名字只出现一次。

- **ContentBlock → ContentItem 映射**：`text → { type:'message', content:[{ type:'output_text', text }] }`；`reasoning → { type:'reasoning', content:[{ type:'output_text', text }] }`（推理/思考过程；每块**独立成项**，**不聚合轮数、不标注 `count`**，与运行时流式一致）；`tool_use → { type:'tool_call', id, name, args }`（**每个工具调用独立成项，不建 `tool_call_group` 分组**；`args` 取 `input`：对象直接用、JSON 字符串解析、解析失败则不写该字段），唯一例外 `tool_use{name='ask_user'} → { type:'ask_user', id, call_id, args }`（由 `FAiChat` 的 `renderDialogueContentItem` 分流到 AskUserCard 渲染，见 [spec/f-ai-chat.md](./f-ai-chat.md) §中断交互）；`tool_result → 经 `tool_use_id` **跨 batch** 匹配对应 `tool_call` / `ask_user` 项并回填 `result`（`tool_call` 另回填 `is_error`）字段（tool_result 与 tool_use 可能跨 batch，如 ask_user 的 tool_use 在 batch N、用户回答的 tool_result 在 batch N+1）。配对**顺序无关**：适配前 **MUST 预扫描**全部 `tool_result` 建立 `tool_use_id → {content, is_error}` 索引，处理 `tool_use` 时直接回填——`/api/message/list` 按 `updated_at DESC` 返回且同毫秒落库时 `tool_result` 记录可能排在 `tool_use` 之前，依赖先 use 后 result 的单遍配对会漏配 → `tool_call` 永久 loading`；`file → { type:'file', path }`（用户上传文件引用块，path 为 workspace 相对路径；仅出现在 user 消息，见下「user 消息」规则）；`artifact → 同 batch 聚合为**一项** `{ type:'artifact', artifacts: [{ path, suffix?, size? }] }`（`artifacts` 为产物条目数组；同 `path` 命中只更新 `size`，粒度与运行时流式一致）。

  - **content 展示顺序**：**MUST NOT** 排序——**完全保留后端块原序**（ADR-017「自然序」）。后端块序本身就是「思考 → 提问 / 工具 → 文本」交替的**执行叙事序**，工具调用与思考过程据此自然穿插在正文文本之间，**MUST NOT** 按 `type` 上提到消息顶部。与运行时流式通道口径一致（流式按**事件到达序**，见 [spec/f-ai-chat.md](./f-ai-chat.md) §事件适配），故 run 终态历史刷新**不会**再造成内容项重排。

  - user 消息保持独立 Semi `Message`（`content` 为纯文本 string；**若含 `file` 块则改为** `ContentItem[]`：`text` → `{ type:'message', ... }` 项 + 各 `file` 块 → `{ type:'file', path }` 项，与运行时流式 `createUserMessageWithFiles` 粒度一致，保证历史回显与发送通道渲染一致）。

- **流式消息归属（ADR-002 落地）**：chat 页面 **MUST** 采用 `FAiChat` 封装组件（`components/f-ai-chat/`，见 [spec/f-ai-chat.md](./f-ai-chat.md)），由该组件拥有 ag-ui 事件订阅与运行中的流式消息状态机（占位消息增量、`status` 流转、`generating`）。store 持有历史消息（`MessageRecord[]`），但**不持有**运行中消息的逐字副本。

- **SHOULD** 发送消息流程（由 `FAiChat` 组件内部驱动）：置 `generating=true` → 追加用户消息（`status=completed`）与助手占位消息（`status=in_progress`）→ 经 `agent.runAgent` 订阅 ag-ui 事件流，每收到增量片段即更新占位消息 `content`（逐字渲染）→ 流正常结束置 `status=completed`，异常置 `status=failed`，被停止置 `status=cancelled` → 复位 `generating=false`。

- **MUST NOT** `generating=true` 或 `runState='waiting'` 期间允许再次发起普通发送（由 `FAiChat` 组件内部防重入，`AIChatInput` 显示停止生成按钮 / 禁用态）；`waiting` 态的答案只能经 ask\_user 卡片提交（走 resume，见 [spec/f-ai-chat.md](./f-ai-chat.md) §中断交互）。

### 接口（对齐真实后端 openapi）

- **MUST** 会话类接口（列表 / 创建 / 查单条）经 `apis/base.ts` 统一 axios 实例，base URL 取 `import.meta.env.VITE_API_BASE_URL`（缺失时回退同源 `/api`，dev 时经 Vite proxy 转发到 `http://localhost:8080`）。

- **MUST** 响应**裸返回**业务数据（后端无 `ApiResponse<T>` 包装）；列表接口返回 `PaginatedResult<Conversation>`，单条 / 创建返回 `Conversation`。axios 响应拦截器**不**做 `{ code; message; data }` 解包，仅规范化 HTTP 错误（`4xx/5xx` → `Error`）。

- **MUST** 数据边界做 `Array.isArray` / 结构守卫（防 SPA fallback 的 HTML / 非预期类型导致 `.map` 崩溃）。

- **MUST NOT** services / stores 内重复 try-catch 网络错误（由 axios 层统一处理）。

- **MUST** chat 传输走**两段式**（ADR-006 决策 1）：`POST /chat` **仅发送**（返回 `ChatAcceptResponse` 受理 JSON，不再 SSE 升级）；事件流经 **`GET /chat/stream?conversation_id=xxx`** SSE 通道订阅（`conversation_id` **必填**，不支持空值隐式建会话；建立订阅后首条为就绪 RAW 事件，随后透传 ag-ui 事件，收到 `RUN_FINISHED` / `RUN_ERROR` 后关闭）。

- **MUST** 通道调用时机：① 切换历史聊天窗口时 attach 到该会话（含进行中 run）；② 新会话**首条消息**时按固定时序——`POST /conversation/create` 拿 `conversation_id` → 打开 `GET /chat/stream` → `POST /chat` 发送。点「新建会话」**不触发**任何后端调用（本地草稿态，ADR-006 决策 1）。

- **MUST** `POST /chat` 发送前做**通道健康兜底检查**：`ChatAgent` 以显式状态跟踪通道（connecting / live / dead，**不以 abort 信号伪装健康**）；无通道或已断连（dead）时，立即清退避并重开一条 GET 流，**等待其建立（live）后再 POST**（防「SSE 断连后消息发出但页面无响应」——POST 时无活通道会让 run 事件全部丢弃）；仅当约定超时（`STREAM_READY_TIMEOUT_MS`）内仍不就绪才放行，错过的事件由终态历史刷新兜底补齐。

- **MUST** `POST /chat` 请求体为**自建** **`RunAgentInput`**（`schemas/agent` 定义，字段对齐 ag-ui 结构与后端契约，ADR-006 §2 修订：类型自建、不依赖 `@ag-ui/core`），支持两种 job 模式（由是否含 `resume` 区分）：**run 模式**（无 `resume`，`messages` 取末条 user 消息，发起正常对话）；**resume 模式**（带 `resume: ResumeEntry[]`，`messages` 可为空，恢复 ask\_user 中断）。`Conversation.status` 为 `running` / `waiting` 时后端 422 拦截非法请求（`running` 拒绝任何请求，`waiting` 仅放行 resume）。

- **MUST** 停止走 `POST /chat/stop`（协作式停止，ADR-025）：`FAiChat` 的 `stopGenerate` → `agent.abortRun()` → POST `ChatStopInput{threadId}`；幂等（`accepted` / `waiting_hint` / `noop` 均 200）。

- **MUST** 用户文件上传走两段式（ADR-018）：先 `POST /upload/{conversation_id}`（multipart 单文件，经 axios Bearer 鉴权）拿到 `path`，再经 `FAiChat` 注入的 `uploadFile` 回调把 path 放入 `POST /chat` 消息的 `file` 块（`content` 为块数组时含 `{type:'file', path}`）。时序由 `FAiChat` 内部编排（见 [spec/f-ai-chat.md](./f-ai-chat.md) §文件上传）：首聊草稿 attach 时无 conversation_id → **挂起不当即上传**，发送时 `ensureThreadId` 建会话后再统一上传；续聊 attach 即传拿 path。pages **MUST** 向 `FAiChat` 注入 `uploadFile`（转调 `chatService.uploadConversationFile`），否则带文件发送报错。

- **MUST** 传输请求（`ChatAgent` fetch）带 `Authorization: Bearer <token>` 鉴权（token 由 pages 从 auth-store 取，注入 `chatService.createAgent(conversationId | null, token)`）；`ChatAgent` 自行规范化 HTTP 错误（非 2xx → `throw new Error`）。

- **MUST NOT** services 直接读 auth-store（保持 services 无状态、可单测）；token 由调用方（pages）注入。

- **流式落点（ADR-002 落地）**：chat 页面 **MUST** 采用 `FAiChat` 组件（见 [spec/f-ai-chat.md](./f-ai-chat.md)），ag-ui 事件订阅 / 映射 / 状态机归 `components/f-ai-chat/`，**不污染** schemas / services / stores；services 只负责构造 / 提供 `ChatAgentSurface`（自建 `ChatAgent`：两段式传输 + 鉴权 + 通道断线重连）。

### 鉴权（ADR-004 落地）

- **MUST** 所有受保护接口（会话类 + 流式）经 axios 请求拦截器自动注入 `Authorization: Bearer <token>`（token 取自 `localStorage`，详见 [spec/auth.md](./auth.md)）。

- **MUST** HTTP 401 触发登出（清 `localStorage` token / user）并跳转 `/login`（详见 [spec/auth.md](./auth.md)）。

- **MUST** 传输鉴权独立处理（`ChatAgent` 不走 axios）：pages 从 auth-store 取 token，经 `chatService.createAgent(conversationId | null, token)` 注入 agent fetch headers（`Authorization: Bearer <token>`）。

### 页面 / 组件

- **MUST** 对话区与输入区由 `FAiChat` 封装组件统一承载（见 [spec/f-ai-chat.md](./f-ai-chat.md)）：pages 注入 `agent`（`ChatAgentSurface`，含鉴权）、`initialMessages`（适配后的历史消息）；`AIChatDialogue` 的 `chats` / `generating` 与 `AIChatInput` 的 `onMessageSend` / `onStopGenerate` 由组件内部驱动，pages 不再直连。

- **MUST** pages 传入 `onError` 回调，用 Semi `Toast.error` 展示 run 失败 / 传输错误，**不得**静默吞错。

- **MUST** pages 读取 `Conversation.status` 驱动输入框锁定：`running` / `waiting` 态锁定输入框（经 `FAiChat` 的 `runState` 或受控态传递）；`waiting` 态额外提示中断待决策（见 [spec/f-ai-chat.md](./f-ai-chat.md) §中断交互）。

- **MUST** 历史区用 Semi `List` 渲染 `conversations`，点击项触发 `selectConversation`（异步：切换 `activeConversationId` + `chatKey` + 加载该会话历史消息）。

- **MUST** `loadingMessages=true` 时不渲染 `FAiChat`（显示 `Spin`），数据就绪后挂载 `FAiChat`（`key={chatKey ?? 'draft'}` 重挂载，`initialMessages` 在首次挂载同步生效；草稿态 chatKey=null 也可渲染）。

- **SHOULD** 页面挂载时调用 `useChatStore.loadConversations()` 加载会话列表，并默认选中首个会话（若有，联动加载其历史消息）。

- **MUST NOT** `components/` 直接依赖 `services` / `stores`（数据由 pages 注入）。

## 边界条件

- **空状态**：无会话时，对话区显示空态、历史区空、输入区可用；「新建会话」进入**草稿态**（chatKey=null，零后端调用），直接输入即发首条消息（agent 惰性建会话，ADR-006 决策 1）。

- **会话切换**：切换 `activeConversationId` 时 **MUST** 同步 `chatKey` 并经 `chatService.listMessages` 加载历史消息，经 pages 适配注入 `FAiChat` 的 `initialMessages`；草稿态 `messages=[]`（从空白开始）。agent run 时后端按 `threadId`（= conversation\_id）重建上下文（后端 source of truth）。

- **停止生成**：由 `FAiChat` 组件 `onStopGenerate` 调 `agent.abortRun()` → **`POST /chat/stop`**（协作式停止，幂等，ADR-025）；**MUST** 复位 `generating` 并把占位助手消息置 `status=cancelled`（已收到的增量内容保留），随后触发终态历史刷新（补充决策 4，后端落库内容为准）。

- **断线重连与防御**：`GET /chat/stream` 通道断线由 `ChatAgent` 负责重连（指数退避重开）；后端**不补发**错过的事件——前端收到 delta/end 而之前未收到对应 start 时**静默丢弃**（补充决策 3，见 [spec/f-ai-chat.md](./f-ai-chat.md) §事件适配）。

- **终态历史刷新**：每次 run 进入终态（`RUN_FINISHED` success / `RUN_ERROR` / 主动停止 cancelled）后，**MUST** 经 `chatService.listMessages` 拉取一次该会话历史并整体替换对话区展示（补齐断线丢失 delta、工具结果等后端落库内容）；`waiting`（ask\_user 中断）为暂停态**不触发**（补充决策 4）。

- **中断态（waiting）**：ask\_user 工具触发后 `Conversation.status='waiting'`，`FAiChat` 进入 `runState='waiting'`；**MUST** 锁定输入框。ask\_user 问答卡片统一为 `AskUserMessage`（见 [spec/f-ai-chat.md](./f-ai-chat.md) §中断交互）：通道一由 `adaptMessages` 从历史 `tool_use{name='ask_user'}` + 跨 batch 配对的 `tool_result` 映射（有 result = disabled，无 result = 可交互）；通道二由 `RUN_FINISHED{interrupt}` 映射（无 result），后续 `TOOL_CALL_RESULT` 事件回填 result。卡片 UI 只看 result 有无。用户提交经 resume 恢复 run。

- **流式过程中的异常**：由 `FAiChat` 组件捕获事件流错误，**MUST** 将占位消息置 `status=failed` 并复位 `generating`，经 `onError` 上抛，不残留 `in_progress`；`POST /chat` 受理失败（如 `running` 态非法请求 422）同样置 failed。

- **token 失效**：axios 401 → 登出跳登录；run 中途 token 失效由 `RUN_ERROR` 事件 / POST 失败处理（`FAiChat` 内部 `status=failed`）。

- **类型收窄**：禁止 `as any` / `as unknown as` / `@ts-ignore`；需收窄用类型守卫。

## 未覆盖（留待后续）

- **删除会话 / 会话管理**：后端本批无 DELETE 接口；待后端补充。

- **消息分页加载（更多历史）**：当前只取首页（per\_page=100）；待后端确认游标分页协议后接入"加载更多"。

- **分页扩展**：当前首屏取首页；「加载更多 / 无限滚动」留待真实使用反馈。

- **模型选择 UI**：已接入后端 `/models` 精简列表（ADR-011 §5）：pages 挂载时拉取选项注入 `FAiChat.modelOptions`，选中 `model_id` 经 `onModelSelect` 回传，作为 `createAgent` 的 `options.model_id` 传入惰性建会话闭包（`createConversation.model_id`）；未选则不传该字段，由后端 is\_default 兜底（不塞虚拟测试模型）；平台不支持 BYOK，前端无个人 api-key 配置入口。

- **Agent 选择 UI**：已接入后端 `/agent/list` 已启用列表（ADR-032）：pages 挂载时 `agentService.listOptions()` 拉取选项注入 `FAiChat.agentOptions`，选中 `agent_id` 经 `onAgentSelect` 回传，作为 `createAgent` 的 `options.agent_id` 传入惰性建会话闭包（`createConversation.agent_id`）绑定会话（ADR-032 决策 1：每个对话绑定一次）；会话切换按 `Conversation.agent_id` 回显选中；未选则不绑定（走现状装配）。

- ag-ui 传输与事件消费的**具体实现**（两段式 `ChatAgent`、事件协议适配、防御式增量状态机、断线重连）已由 `services/chat-agent.ts` + `FAiChat` 封装组件落地（见 [spec/f-ai-chat.md](./f-ai-chat.md)）。

- `GET /chat/health`（可用性探测）仅声明端点，前端暂不消费（心跳留待后续）。

- 富文本附件（图片等媒体）上传与会话内 `ContentItem[]` 结构化内容（当前 `content` 为纯文本 / 块数组，其中 `file` 块已支持用户上传文件；图片等媒体预览留待后续）。

- 消息反馈（点赞 / 点踩 / 复制 / 删除 / 重置）回调的业务落地。

| 标识符                  | 描述                                                                                                   |
| -------------------- | ---------------------------------------------------------------------------------------------------- |
| `AdaptedContentItem` | Semi ContentItem 宽松类型（`type` / `call_id` / `name` / `input` / `result` + ask\_user 专用 `id` / `args`） |
| `AdaptedMessage`     | adaptMessages 输出（`id` / `role` / `content` / `status` / `createdAt`）                                 |

