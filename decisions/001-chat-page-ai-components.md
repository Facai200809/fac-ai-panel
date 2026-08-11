# 001-chat-page-ai-components

- 状态：Accepted
- 日期：2026-08-11

## 背景与问题

`src/pages/chat/index.tsx` 目前是骨架页，用三个 `FCard` 划分出网格布局：

```
+--------------------+-----------+
|  对话消息（左上）   |           |
|                    |  历史记录 |
|                    |  (右侧跨行)|
+--------------------+           |
|  输入框（左下）     |           |
+--------------------+-----------+
```

需要：

1. 用 Semi Design 的 **AI 相关组件** 把对话消息区与输入区填出来；
2. 假设一套后端接口，并把 `schemas → apis → services → stores → pages` 全链路配齐。

项目约束（见 `ARCHITECTURE.md` / `coding-rule.md` / `domain-extra-rule.md`）：

- 依赖只能往下走；`schemas` / `assets` 为叶子，**禁止 import 任何上层**（含 Semi-UI）。
- **Semi-UI 优先**：能用 Semi 组件绝不造轮子；样式优先用设计 token。
- 技术栈已含 `@douyinfe/semi-ui`（提供 Ai 类组件）、`axios`、`zustand`、`@ag-ui/client`。

待决策的关键点：选哪一组 Semi 组件、数据层如何与组件类型解耦、假设什么样的接口形态、是否首版就做流式。

## 决策

### 1. 组件选型：采用 AI 类拆分组件，而非 Chat 组合组件

- **对话消息区** → `AIChatDialogue`（Ai 类，`@douyinfe/semi-ui`）
- **输入框区** → `AIChatInput`（Ai 类，富文本基于 tiptap，内置发送 / 停止生成 / 上传 / 引用 / 建议）
- **历史记录区** → Semi `List`（无专门 AI 会话列表组件，`List` 为最贴合的 Semi 原生方案；每项展示会话标题与时间，点击切换）

`roleConfig`（user / assistant / system 的名称与头像）由页面层注入。

### 2. 数据分层：全链路按既有架构贯通

| 层 | 文件 | 职责 |
|----|------|------|
| schemas | `schemas/chat.ts` + `schemas/common.ts` | 领域类型 / DTO（`ChatMessage`、`Conversation`、请求响应结构、`ChatRole`/`ChatStatus` 枚举） |
| apis | `apis/base.ts` + `apis/chat.ts` | axios 实例（拦截器、错误规范化、base URL 取 `VITE_API_BASE_URL`）+ 接口路径声明 |
| services | `services/chat.ts` | 业务编排：列表 / 取消息 / 发送 / 停止 / 建删会话，错误用 `throw new Error` 上抛 |
| stores | `stores/chat.ts` | Zustand：会话列表、当前会话、消息列表、`generating` / loading 标志与动作 |
| pages | `pages/chat/index.tsx` | 采用 `FAiChat` 封装组件（见 [ADR-002](./002-semi-agui-chat-wrapper.md)），负责构造 `AbstractAgent` + 注入 `roleConfig` / 历史消息；不再手写 domain → Semi `Message` 适配 |

### 3. 领域 schema 与 Semi-UI 类型解耦

`schemas/` **不引入** Semi 的 `Message` / `ContentItem` 类型（叶子红线）。`ChatMessage` 按 OpenAI Response 约定自定义（`role` / `content` / `status` / `id` / `createdAt` / `model?`），形状贴近 Semi 所需，**适配（domain → Semi Message）只发生在 pages 层**。这样数据层可独立测试、不耦合 UI 框架。

### 4. 假设接口：会话/消息类走 RESTful，发送走 SSE/ag-ui 流式

假设后端 base URL 为 `VITE_API_BASE_URL`（默认 `/api`，经 Vite 代理）：

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/chat/conversations` | 会话列表 |
| POST | `/chat/conversations` | 新建会话（可选 title） |
| DELETE | `/chat/conversations/:id` | 删除会话 |
| GET | `/chat/conversations/:id/messages` | 某会话的消息列表 |
| POST | `/chat/conversations/:id/messages` | 发送用户消息，**SSE 流式**返回 ag-ui 事件流（助手回复增量） |
| POST | `/chat/conversations/:id/stop` | 停止生成 |

会话 / 消息类接口走统一响应包装 `ApiResponse<T> = { code; message; data }`（`schemas/common.ts`），由 axios 拦截器解包。

**发送（生成）走流式**——首版即上 SSE + `@ag-ui/client`（已含于 `package.json`）：

- **流式状态机由 `FAiChat` 封装组件拥有**（见 [ADR-002](./002-semi-agui-chat-wrapper.md)）：组件内部置 `generating = true` → 追加用户消息 + 助手占位消息（`status=in_progress`）→ 经 `agent.runAgent(parameters, subscriber)` 订阅 ag-ui 事件流 → 增量更新占位消息 → 流结束 `status=completed`（失败 `failed`、被停 `cancelled`）→ 复位 `generating`。
- Semi `AIChatDialogue` 受控 `chats` 随组件内部状态增量逐字渲染。
- **services 只负责构造 / 提供 `AbstractAgent`**（封装 SSE 端点与 ag-ui 事件流解析），**不**做事件 → Message 映射；store 只持有会话列表 / 当前会话 / 持久化历史消息，不持有运行中逐字副本。

> 📌 **分层落点（ADR-002 落地）**：chat 页面 **MUST** 采用 `FAiChat` 封装组件（`components/f-ai-chat/`，见 [spec/f-ai-chat.md](../spec/f-ai-chat.md)），ag-ui 事件订阅 / 映射 / 状态机归组件拥有，**不污染** schemas / services / stores。原「service 订阅 + store 增量」的手写路径不再保留——该职责已收敛进 `FAiChat` 组件，pages 只需构造 agent 与配置注入。

### 备选方案对比

| 方案 | 优点 | 缺点 | 是否采纳 |
|------|------|------|----------|
| **A. AIChatDialogue + AIChatInput 拆分** | 与现有三卡网格天然对应；Ai 类更新激进、功能完整（思考块 / 工具调用 / 引用）；可独立替换对话或输入 | 需页面自行串联两者状态 | ✅ |
| B. `Chat` 组合组件（Plus 类） | 一体化，串联少 | 对话与输入耦合，不适配独立卡片布局；类型体系较旧（status=loading/complete…） | ❌ |
| C. schemas 直接复用 Semi Message 类型 | 零适配 | 违反 schemas 叶子红线（不得 import Semi） | ❌ |
| D. 发送走 SSE / ag-ui 流式（首版即上） | UX 更佳（逐字输出、可中断）；`@ag-ui/client` 已在依赖；Semi Ai 组件原生支持流式 `chats` 受控更新 | 强依赖 ag-ui 协议与 Semi Ai 组件深度封装（事件映射 / 中断重连 / 输入输出协同）—— **已由 `FAiChat` 封装组件（ADR-002）收敛** | ✅（流式状态机归 `FAiChat` 组件拥有，已落地） |

## 理由

1. **贴合既有布局**：页面已用网格把「对话」「输入」拆成两张独立 `FCard`，拆分式组件比组合式更自然，无需破坏布局。
2. **Ai 类组件优先**：用户明确要求「AI 相关组件」，且 Ai 类（`AIChatDialogue` / `AIChatInput`）是 Semi 当前主推，OpenAI Response 格式开箱即用，扩展性（思考块、工具调用、annotation）远优于 Plus 类 `Chat`。
3. **遵守架构红线**：schemas 解耦保证叶子纯净，依赖只往下走，数据层可单测、不绑 UI。
4. **历史区不造轮子**：Semi 无专用 AI 会话列表组件，`List` 是最小够用的原生方案，满足「Semi-UI 优先」。
5. **发送走流式 + 组件化收敛**：生成类交互首版即上 SSE / `@ag-ui/client`，逐字输出 + 可中断的体验是 AI 对话的基线预期；消息格式遵循 OpenAI 约定，Semi `AIChatDialogue` 受控 `chats` 天然支持流式增量渲染。ag-ui 事件订阅 / 映射 / 状态机的复杂度由 `FAiChat` 封装组件（ADR-002）统一收敛，pages 只需构造 agent + 注入配置——既不引入额外分层，又不让流式胶水代码散落到 services / stores，保持数据层纯净。

## 正面后果

- Chat 页面一次性补齐全链路，后续 agent / skill 等页面可复用分层范式。
- 数据层与 UI 解耦，store / service 可独立单测。
- 组件受控（`chats` / `generating`），状态可预测。
- 首版即流式，UX 达 AI 对话基线（逐字输出、可中断、`in_progress` 可视）。
- **ag-ui 流式复杂度收敛进 `FAiChat` 组件**（ADR-002 落地），pages 只注入 agent + 配置；services / stores 不沾染事件胶水代码，可独立演进与测试。

## 负面后果与缓解

- **历史消息适配**：domain `ChatMessage`（持久化历史）→ Semi `Message` 的形状适配仍发生在 pages 层（把 store 加载的历史消息转成 `FAiChat` 的 `initialMessages` / `controlledChats`）。→ 缓解：`ChatMessage` 形状已贴近 Semi `Message`，转换成本极低；**运行中的流式适配由 `FAiChat` 内部 `ag-ui-adapter` 处理，pages 不感知**。
- **接口为假设**：真实后端路径 / 包装结构可能不同。→ 缓解：路径与包装集中在 `apis/`，调整面收敛；契约（`spec/chat.md`）显式标注「假设接口」。
- **agent 构造耦合**：pages 需构造 `AbstractAgent`（封装 SSE 端点），`AbstractAgent` 的具体实现（如 `HttpAgent`）需与后端 ag-ui 事件协议对齐。→ 缓解：agent 构造集中在 services，pages 仅注入；后端协议变化只改 services。

## 修订记录

| 日期 | 变更摘要 |
|------|----------|
| 2026-08-11 | 初次建档：组件选型、数据分层、schema 解耦、假设接口四项决策 |
| 2026-08-11 | 决策#4 修订：发送由「首版非流式、预留流式」改为「首版即 SSE/ag-ui 流式」；详细 ag-ui 接入另立独立 plan，本 ADR 仅定方向与分层落点；同步更新备选 D、理由#5、正负面后果 |
| 2026-08-11 | 决策#4 补充：分层落点被 ADR-002 细化——采用 `FAiChat` 组件时流式状态机由组件拥有（非 services/stores），本条款的手写路径保留为可选 |
| 2026-08-11 | 决策#2/#4 定稿：chat 页面 **MUST** 采用 `FAiChat` 封装组件（ADR-002 已落地），撤销「service 订阅 + store 增量」手写路径；pages 职责改为构造 `AbstractAgent` + 注入配置；同步更新备选 D、理由#5、正负面后果 |
