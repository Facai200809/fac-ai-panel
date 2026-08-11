# 步骤 02：apis 接口层

> 文件：`src/apis/base.ts`、`src/apis/chat.ts`
> 依赖：[步骤 01](./01-schemas.md)（schemas 类型）

---

## 目标

封装 axios 实例（base URL + 拦截器 + 错误规范化）与 chat 领域接口路径声明。会话/消息类走 axios RESTful；流式端点提供 URL 构造器供 `HttpAgent` 消费（HttpAgent 用 fetch，不经 axios）。

---

## 模块结构

```
src/apis/
├── base.ts    ← axios 实例：baseURL + 请求/响应拦截器 + 错误规范化
└── chat.ts    ← chatApi：路径常量 + 会话/消息 CRUD + 流式端点 URL 构造
```

---

## 核心定义

### `src/apis/base.ts`

```ts
import axios from 'axios';

// base URL：VITE_ 前缀环境变量，缺失回退 /api（经 Vite 代理）
const API_BASE_URL: string = import.meta.env.VITE_API_BASE_URL ?? '/api';

/** 统一 axios 实例 */
const http = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
});

// ── 请求拦截器：注入鉴权头（占位，后续接登录态）──
http.interceptors.request.use((config) => {
  // TODO: 接入登录态后补充 Authorization
  return config;
});

// ── 响应拦截器：解包 ApiResponse<T>，规范化错误 ──
http.interceptors.response.use(
  (response) => {
    // 约定后端统一返回 { code, message, data }；解包后业务层直接拿 data
    const body = response.data;
    if (body && typeof body.code === 'number') {
      if (body.code !== 0 && body.code !== 200) {
        // 业务错误：统一转 Error 上抛
        throw new Error(body.message ?? '请求失败');
      }
      return { ...response, data: body.data };
    }
    return response;
  },
  (error) => {
    // HTTP 错误规范化为 Error（业务层不重复 try-catch 网络错误）
    const msg = error?.response?.data?.message ?? error?.message ?? '网络错误';
    return Promise.reject(new Error(msg));
  },
);

export { http, API_BASE_URL };
```

### `src/apis/chat.ts`

```ts
import type {
  Conversation,
  ConversationListResponse,
  MessageListResponse,
  CreateConversationRequest,
  CreateConversationResponse,
} from '@/schemas/chat';
import { http, API_BASE_URL } from './base';

// ════════════════════════════════════════════
// 路径常量（集中管理，后端路径变更只改此处）
// ════════════════════════════════════════════

const CHAT_BASE = '/chat';

const CHAT_PATHS = {
  conversations: `${CHAT_BASE}/conversations`,
  conversation: (id: string) => `${CHAT_BASE}/conversations/${id}`,
  messages: (id: string) => `${CHAT_BASE}/conversations/${id}/messages`,
  stop: (id: string) => `${CHAT_BASE}/conversations/${id}/stop`,
} as const;

// ════════════════════════════════════════════
// chatApi：接口路径声明 + 入参/返回引用 schemas
// ════════════════════════════════════════════

const chatApi = {
  /** 会话列表 */
  fetchConversationList(): Promise<ConversationListResponse> {
    return http.get<ConversationListResponse>(CHAT_PATHS.conversations).then((r) => r.data);
  },

  /** 某会话的消息列表 */
  fetchMessages(conversationId: string): Promise<MessageListResponse> {
    return http.get<MessageListResponse>(CHAT_PATHS.messages(conversationId)).then((r) => r.data);
  },

  /** 新建会话 */
  createConversation(req: CreateConversationRequest): Promise<CreateConversationResponse> {
    return http.post<CreateConversationResponse>(CHAT_PATHS.conversations, req).then((r) => r.data);
  },

  /** 删除会话 */
  deleteConversation(id: string): Promise<void> {
    return http.delete(CHAT_PATHS.conversation(id)).then(() => undefined);
  },

  /** 停止生成（通知后端中止当前 run 的服务端资源） */
  stopGenerate(conversationId: string): Promise<void> {
    return http.post(CHAT_PATHS.stop(conversationId)).then(() => undefined);
  },

  /**
   * 流式发送端点 URL（HttpAgent 直接消费）。
   * 发送（生成）走 SSE/ag-ui，经 HttpAgent 的 fetch + SSE，不经 axios。
   * service.createAgent() 用此 URL 构造 HttpAgent。
   */
  messagesStreamUrl(conversationId: string): string {
    return `${API_BASE_URL}${CHAT_PATHS.messages(conversationId)}`;
  },
};

export { chatApi, CHAT_PATHS };
```

> `import.meta.env.VITE_API_BASE_URL` 需有类型声明。若 `src/vite-env.d.ts` 不含 `ImportMetaEnv` 定义，需补充：
> ```ts
> interface ImportMetaEnv { readonly VITE_API_BASE_URL?: string }
> interface ImportMeta { readonly env: ImportMetaEnv }
> ```

---

## 调用关系

```
schemas/chat.ts ──────────────────────────┐
schemas/common.ts（隐式经 ApiResponse 解包）─┤
                                          ▼
apis/base.ts (http, API_BASE_URL) ──┐
                                    ├─→ apis/chat.ts (chatApi)
                                    │         │
                                    │         ├─ axios CRUD ──→ services/chat.ts
                                    │         └─ messagesStreamUrl() ──→ services/chat.ts
                                    │                 （构造 HttpAgent.url）
                                    └─→ 其他领域 apis（未来）
```

数据流：

```
GET  /chat/conversations              → chatApi.fetchConversationList() → Conversation[]
GET  /chat/conversations/:id/messages → chatApi.fetchMessages(id)       → ChatMessage[]
POST /chat/conversations              → chatApi.createConversation(req) → CreateConversationResponse
DELETE /chat/conversations/:id        → chatApi.deleteConversation(id)  → void
POST /chat/conversations/:id/stop     → chatApi.stopGenerate(id)        → void
POST /chat/conversations/:id/messages → chatApi.messagesStreamUrl(id)   → URL（HttpAgent fetch+SSE）
```

---

## 设计要点

1. **流式不经 axios**：`HttpAgent` 内部用 fetch 读 SSE 流，无法走 axios 拦截器。因此 `chatApi.messagesStreamUrl()` 只返回完整 URL 字符串，base URL 与 axios 实例共用 `API_BASE_URL`，保证两端点同源。契约中 `chatApi.sendMessage` 的语义由 `messagesStreamUrl` + `HttpAgent` 共同实现。
2. **错误集中在拦截器**：响应拦截器解包 `ApiResponse` 并把业务错误 / HTTP 错误统一转 `Error` 上抛（coding-rule §3）；services / stores 不重复 try-catch 网络错误。
3. **路径集中**：`CHAT_PATHS` 常量集中所有 chat 端点，后端路径调整只改此处，符合「配置不散落」（coding-rule §5）。
4. **鉴权占位**：请求拦截器预留 `Authorization` 注入点，首版无登录态先留 TODO，不引入未使用的复杂度。
