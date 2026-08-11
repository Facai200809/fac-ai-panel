# 步骤 01：schemas 领域类型

> 文件：`src/schemas/common.ts`、`src/schemas/chat.ts`
> 依赖：无（叶子模块，全链路基础）

---

## 目标

定义 chat 领域的全部纯类型 / DTO 与跨领域通用响应包装。叶子模块，无逻辑、无副作用、不 import 任何上层（含 Semi-UI / ag-ui）。

---

## 模块结构

```
src/schemas/
├── common.ts   ← 通用响应包装 ApiResponse<T>
└── chat.ts     ← chat 领域类型 / 枚举 / 请求响应 DTO
```

---

## 核心定义

### `src/schemas/common.ts`

```ts
/**
 * 统一响应包装。
 * axios 响应拦截器（apis/base.ts）剥离此结构，业务层只拿 data。
 */
interface ApiResponse<T> {
  code: number;
  message: string;
  data: T;
}

export type { ApiResponse };
```

### `src/schemas/chat.ts`

```ts
// ════════════════════════════════════════════
// 角色与状态（OpenAI Response 约定）
// ════════════════════════════════════════════

/** 消息角色 */
type ChatRole = 'user' | 'assistant' | 'system';

/** 消息生命周期状态 */
type ChatStatus =
  | 'queued'
  | 'in_progress'
  | 'incomplete'
  | 'completed'
  | 'failed'
  | 'cancelled';

// ════════════════════════════════════════════
// 领域模型
// ════════════════════════════════════════════

/**
 * chat 领域消息（持久化历史 + 流式结束后落地的助手消息）。
 * 形状贴近 Semi AIChatDialogue 的 Message，但保持领域独立——
 * → Semi Message 的适配只发生在 pages/chat（见步骤 05）。
 */
interface ChatMessage {
  /** 会话内唯一 ID，用作 Semi 列表 key 与受控更新 */
  id: string;
  role: ChatRole;
  /** 首版为纯文本 */
  content: string;
  status: ChatStatus;
  /** ISO 时间字符串 */
  createdAt: string;
  /** 助手消息可选的模型标识 */
  model?: string;
}

/** 会话摘要（列表项） */
interface Conversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
}

// ════════════════════════════════════════════
// 请求 / 响应 DTO
// ════════════════════════════════════════════

/** 发送用户消息请求（会话/消息类记录用；流式发送本身经 HttpAgent，不经此 DTO） */
interface SendMessageRequest {
  conversationId: string;
  content: string;
}

/** 新建会话请求 */
interface CreateConversationRequest {
  title?: string;
}

/** 新建会话响应 */
interface CreateConversationResponse {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

/** 会话列表响应（经 ApiResponse 解包后的 data 类型） */
type ConversationListResponse = Conversation[];

/** 消息列表响应（经 ApiResponse 解包后的 data 类型） */
type MessageListResponse = ChatMessage[];

export type {
  ChatRole,
  ChatStatus,
  ChatMessage,
  Conversation,
  SendMessageRequest,
  CreateConversationRequest,
  CreateConversationResponse,
  ConversationListResponse,
  MessageListResponse,
};
```

---

## 调用关系

```
schemas/chat.ts ──被引用──┐
schemas/common.ts ──被引用──┤
                          ├─→ apis/chat.ts（接口入参/返回类型）
                          ├─→ services/chat.ts（业务函数签名）
                          ├─→ stores/chat.ts（state 字段类型）
                          └─→ pages/chat/（领域消息 → Semi Message 适配源）
```

---

## 设计要点

1. **schemas 不引入 Semi / ag-ui 类型**：`ChatMessage` 按领域自定义，避免叶子反向耦合 UI 框架（红线）。与 Semi `Message` 的形状差异（如 `content` 为纯字符串 vs Semi 的 `string | ContentItem[]`）由 pages 层适配。
2. **ChatStatus 覆盖流式生命周期**：`in_progress` / `completed` / `failed` / `cancelled` 对应 `FAiChat` 流式状态机的占位消息流转；`queued` / `incomplete` 为后端可能返回的中间态。
3. **SendMessageRequest 保留但非流式主路径**：流式发送经 `HttpAgent`（fetch + SSE），`SendMessageRequest` 仅用于「记录用户消息」类 RESTful 调用（若后端需要单独落库）；首版 service 不强依赖。
4. **响应 DTO 拆分 data 类型**：`ConversationListResponse` / `MessageListResponse` 是 `ApiResponse<T>` 的 `T`，apis 层泛型解包后业务层直接拿到。
