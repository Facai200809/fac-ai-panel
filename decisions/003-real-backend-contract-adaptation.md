# 003-real-backend-contract-adaptation

- 状态：Accepted
- 日期：2026-08-11

## 背景与问题

ADR-001 / ADR-002 假设了一套后端接口（base URL `/api`、统一 `ApiResponse<T>` 包装、`/chat/conversations/:id/messages` 路径、会话/消息 CRUD）。现真实后端 openapi 落地（`docs/external/openapi.yaml`），契约与假设存在显著差异：

1. **base URL / 代理**：后端独立服务 `http://localhost:8080`，非 Vite 内置 `/api`。
2. **响应包装**：后端**裸返回**业务数据，无 `ApiResponse<T> = { code; message; data }` 包装；列表为 `PaginatedResult<T> = { items; total; page; per_page; total_pages }`。
3. **字段命名**：后端 `snake_case`（`created_at` / `user_id` / `max_turns` …），前端此前 schemas 假设的是 `camelCase`。
4. **会话路径**：`/conversation/list`（分页 GET）、`/conversation/create`（POST）、`/conversation/{id}`（GET 单条）——与假设的 `/chat/conversations` 路径族完全不同。
5. **会话字段**：真实 `Conversation` 字段更丰富（`tenant_id` / `model` / `status` / `max_turns` / `max_cost_usd` / `total_turns` / `total_cost_usd` / `system_prompt`），且**不含 `messages` 字段**（历史消息不在本批接口范围）。
6. **创建会话必填字段**：`CreateConversationRequest` 必填 `title` + `model`（前端需选默认模型），非假设的可选 `title`。
7. **流式端点**：`POST /chat`（单端点，`threadId` 在 body 即 `RunAgentInput`，对应 conversation_id 十进制字符串），**非** `/chat/conversations/:id/messages`；`threadId === Conversation.id` 已由后端确认，保留现状（不改前端生号方案，见 ADR-001 修订）。
8. **分页**：`/conversation/list` 是分页查询（`page` / `per_page` / `user_id` 过滤），非一次性全量列表。

待决策：数据层（schemas / apis / services / stores / pages）如何承接真实契约，是否保留 `ApiResponse` 解包、字段映射放哪一层、历史消息加载缺失如何处理。

项目约束（`ARCHITECTURE.md` / `coding-rule.md` / `domain-extra-rule.md`）不变：依赖只往下走、schemas 纯叶子、Semi-UI 优先。

## 决策

### 1. base URL：同源 `/api` + Vite proxy 转发（修订：2026-08-11）

`apis/base.ts` 的 `API_BASE_URL` 默认值为同源 `/api`，dev 时由 Vite `server.proxy` 把 `/api` 转发到后端 `http://localhost:8080`（rewrite 去掉 `/api` 前缀），生产由 nginx 等反代同样转发。仍允许 `VITE_API_BASE_URL` 环境变量覆盖（如直连后端绝对地址）。HttpAgent 的流式端点 URL 同源共用此 base URL。

> 修订说明：原决策为"固定 `http://localhost:8080`"。改为同源 `/api` + proxy 是为了消除 CORS（后端未配跨域头），并使 dev / prod 环境行为一致（都走同源 + 反代），不依赖后端开启 CORS。

### 2. 响应包装：移除 `ApiResponse<T>` 解包，schemas 直连后端裸返回结构

- `schemas/common.ts` 删除 `ApiResponse<T>`，改为 `PaginatedResult<T>`（匹配后端 `PaginatedResult`）。
- `apis/base.ts` 响应拦截器**移除** `{ code; message; data }` 解包逻辑，仅保留 HTTP 错误规范化（`HTTP 4xx/5xx` → `Error`）。
- 业务层直接消费后端裸返回的字段结构。

### 3. 字段命名：schemas 采用后端 `snake_case`，不做字段映射

schemas（`ChatMessage` / `Conversation` / `User` / `LoginRequest` / `LoginResponse` 等）字段直接用后端 `snake_case` 命名（`created_at` / `user_id` / `max_turns` …），**不在 apis 层做 snake ↔ camel 映射**。

- 理由：后端是 source of truth，映射层只会增加维护成本与字段遗漏风险；TS 对 snake_case 字段无障碍。
- 例外：前端内部局部变量、函数参数仍用 `camelCase`（语言惯例），仅领域 DTO 字段对齐后端。

### 4. 接口路径：按真实 openapi 重命名与拆分

原假设的 `apis/chat.ts`（含会话/消息 CRUD + 流式 URL）拆分重构：

| apis 文件 | 路径 | 职责 |
|----------|------|------|
| `apis/auth.ts` | `POST /auth/login` | 登录 |
| `apis/conversation.ts` | `GET /conversation/list`、`POST /conversation/create`、`GET /conversation/{id}` | 会话列表（分页）/ 创建 / 查单条 |
| `apis/message.ts` | `GET /message/list`、`GET /message/{id}` | 历史消息列表（分页，按 conversation_id 过滤）/ 查单条（修订新增） |
| `apis/chat.ts` | `POST /chat`（流式端点 URL 构造） | 流式发送：HttpAgent 用此 URL + fetch+SSE |

`CHAT_PATHS` 常量按真实路径重写（`/conversation/...`、`/chat`）。

### 5. 会话列表：分页查询，首屏取首页

`/conversation/list` 是分页接口。`chatService.listConversations()` 取**首页**（`page=1`，`per_page` 取合理默认如 50），返回 `PaginatedResult<Conversation>`，store 持有 `items`。本批不做「加载更多 / 无限滚动」，留待后续。

### 6. 历史消息加载：经 `GET /message/list?conversation_id=` 加载（修订：2026-08-11）

后端提供 `GET /message/list`（分页，可按 `conversation_id` 过滤），返回 `PaginatedResult<MessageRecord>`。`MessageRecord.content` 为 `ContentBlock[]`（ag-ui content block 结构：text / tool_use / tool_result），区别于流式 `ChatMessage.content: string`。

- `apis/message.ts`：`messageApi.fetchList({ conversation_id, page, per_page })` → `PaginatedResult<MessageRecord>`（含 items 非数组降级守卫）。
- `chatService.listMessages(conversationId)`：取首页（page=1，per_page=100 覆盖常规对话长度）。
- `stores/chat.ts`：持有 `messages` / `loadingMessages`；`selectConversation` 改异步（加载历史，含防竞态——仅在 activeConversationId 未变时写入）。
- `pages/chat/adapt-messages.ts`：`MessageRecord[]` 适配为 Semi `Message[]`。适配规则：
  - **role 映射**：`human/user → user`；`ai/assistant/tool → assistant`（tool 按 assistant 处理，避免 Semi roleConfig 缺失报 avatar 错误）；`system` 跳过。
  - **batch 聚合**：同一 `batch` 内的 assistant/tool 记录合并为一条 Semi `Message`（`content: ContentItem[]`），使每个 batch（= 一次 user_input 轮次）的 AI 头像 / 名字只出现一次。
  - **ContentBlock → ContentItem**：`text → { type:'message' }`；`tool_use → { type:'custom_tool_call' }`；`tool_result → 匹配同 batch 内 call_id 对应的 tool_use 附加 result`。
  - user 消息保持独立 Semi `Message`（content 为 string）。
- `FAiChat` 挂载时 `loadingMessages=true` 不渲染（显示 Spin），数据就绪后挂载并注入 `initialMessages`（`key={activeConversationId}` 重挂载，initialMessages 在首次挂载同步生效）。

> 修订说明：原决策为"移除历史消息加载（后端本批不含）"。修订原因是后端 openapi 实际提供了 `GET /message/list?conversation_id=` 接口，原决策对此判断有误。本批只取首页（per_page=100），「加载更多 / 游标分页」留待后续。

### 7. 创建会话：前端提供默认 title + model

`POST /conversation/create` 必填 `title` + `model`。`chatService.createConversation()` 签名调整为接收这两个字段（title 可由前端给默认值如「新会话」+ 时间戳，model 取项目默认如 `gpt-4o-mini`，后续接入模型选择 UI 后可显式传入）。

### 8. 流式端点：`POST /chat`，threadId 仍取 Conversation.id

- `apis/chat.ts` 提供 `chatStreamUrl()` 构造 `${API_BASE_URL}/chat`。
- `chatService.createAgent(conversationId)` 用 `chatStreamUrl()` + `threadId: conversationId` 构造 `HttpAgent`（`HttpAgent` 在 `runAgent` 时把 `RunAgentInput` 含 `threadId`、`messages` 发往 `POST /chat`）。
- 维持 ADR-001 现状：**threadId 由后端 conversationID 担任，不改前端生号**。

### 备选方案对比

| 方案 | 优点 | 缺点 | 是否采纳 |
|------|------|------|----------|
| **A. schemas snake_case 直连 + 移除 ApiResponse 解包** | 零映射样板；后端契约直接反映到类型；改动集中 | 前端领域对象字段 snake_case（与 TS 惯例略违） | ✅ |
| B. schemas 保持 camelCase + apis 层做 snake↔camel 映射 | 前端代码风格统一 | 映射层易漏字段、增维护成本、调试要双向对照 | ❌ |
| C. 保留 ApiResponse 解包（后端补一层包装） | 前端拦截器不动 | 违反后端实际契约；要求后端改接口；包装冗余 | ❌ |
| D. 历史消息：前端缓存 + 重建 | 离线可看历史 | 后端已有 source of truth；重复存储 | ❌（采用后端 `/message/list` 直查，不前端缓存） |
| E. 分页列表：全量加载（per_page=很大） | 前端无需分页 UI | 数据量大时性能差；不符合后端分页契约 | ❌（取首页，后续按需扩展） |

## 理由

1. **后端是契约 source of truth**：真实 openapi 已固化，前端数据层应贴合后端，而非让后端迁就前端假设。映射层只在「前后端命名约定冲突且无法对齐」时才有价值——本项后端 snake_case 是稳定约定，直连成本最低。
2. **移除 ApiResponse 解包消除冗余**：后端已用 HTTP 状态码表达错误（401/404/400/500），响应体即业务数据；保留 `{ code; message; data }` 解包会与 HTTP 状态码语义重叠，且要求后端额外包装。
3. **分页是后端契约**：`/conversation/list` 强制分页，首屏取首页满足「会话切换」主流程，无限滚动 / 加载更多留待真实使用反馈后再做，避免过度设计。
4. **历史消息经后端 `/message/list` 直查**（修订）：后端提供 `GET /message/list?conversation_id=`，前端切换会话时直查首页（per_page=100）即可覆盖常规对话长度。`MessageRecord.content` 为 `ContentBlock[]`（ag-ui 结构化数组），适配到 Semi `Message` 时按 batch 聚合（每轮 AI 头像只出现一次），tool 消息按 assistant 处理（避免 roleConfig 缺失报错）。「加载更多 / 游标分页」留待后续。
5. **创建会话必填 title + model 不阻塞**：前端给合理默认值即可，后续接入「模型选择」UI 后改为显式传入；后端强制这两个字段是为了成本 / 轮次配额归属，不可省。
6. **threadId 保留后端发号**：见 ADR-001 修订——后端 conversationID 是唯一线索字段，前端生号会要求后端新增字段并改造跟踪链路，成本远大于收益。

## 正面后果

- 数据层与真实后端契约一一对齐，后续后端字段变更只需改 schemas 对应字段，无映射层间接层。
- `apis/base.ts` 简化（移除 ApiResponse 解包），拦截器只管 HTTP 错误规范化。
- schemas 成为后端 openapi 的 TypeScript 镜像，可作为前后端契约对齐的校验点。
- 分页 / 会话字段更贴近真实业务（租户、模型、配额、状态），为后续管理页（agent / user / settings）扩展打基础。

## 负面后果与缓解

- **领域字段 snake_case 与 TS 惯例相左**：→ 缓解：仅领域 DTO 字段 snake_case，函数 / 变量 / 组件 props 仍 camelCase；TS 与 Semi 均无障碍；团队约定在 coding-rule 中固化「领域 DTO 字段对齐后端命名」。
- **历史消息只取首页（per_page=100），超长对话看不到更早的历史**：→ 缓解：本批覆盖常规对话长度（100 条 / 首页），「加载更多 / 游标分页」留待后续按真实使用反馈接入。
- **createConversation 必填 model，前端需选默认值**：→ 缓解：service 层给项目默认模型常量（如 `gpt-4o-mini`），后续接入模型选择 UI 后由调用方显式传入。
- **ADR-001 假设接口失效**：→ 缓解：本 ADR 显式取代 ADR-001 决策#4 的接口假设部分；ADR-001 的组件选型（决策#1）、schema 解耦原则（决策#3）、FAiChat 分层落点（决策#2/#4 由 ADR-002 落地）仍有效。spec/chat.md 同步更新（facai-contract）。

## 修订记录

| 日期 | 变更摘要 |
|------|----------|
| 2026-08-11 | 初次建档：真实后端 openapi 落地，数据层契约全面对齐（base URL / 无包装 / snake_case / 路径重命名 / 分页 / 移除历史消息 / threadId 保留后端发号） |
| 2026-08-11 | 修订 §1：base URL 从"固定 `http://localhost:8080`"改为"同源 `/api` + Vite proxy 转发"，消除 CORS 依赖，dev/prod 行为一致 |
| 2026-08-11 | 修订 §6：后端实际提供 `GET /message/list?conversation_id=`，历史消息加载从"移除"改为"已实现"（apis/message.ts + chatService.listMessages + store 异步加载 + adapt-messages.ts batch 聚合适配）；同步更新接口路径表、备选方案 D、理由 #4、负面后果 |
| 2026-08-14 | 决策#8 被取代：流式端点由「`POST /chat` 单端点 SSE」改为「`GET /chat/stream` SSE 通道 + `POST /chat` 仅发送」，`HttpAgent` 运行时依赖移除，见 [ADR-006](./006-chat-transport-split.md)（本 ADR 其余决策不变） |
