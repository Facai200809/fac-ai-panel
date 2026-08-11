# 步骤 01：apis 层（重写 chat + 新建 conversation + 新建 auth）

> 文件：`src/apis/chat.ts`（重写）、`src/apis/conversation.ts`（新建）、`src/apis/auth.ts`（新建）
> 依赖：`src/schemas/*`（已完成）、`src/apis/base.ts`（已完成）

---

## 目标

修复编译红 + 把接口路径声明对齐真实后端 openapi：
- `apis/chat.ts` 重写为**仅流式端点 URL 构造**（`POST /chat`，不经 axios）；
- `apis/conversation.ts` 新建：会话列表（分页）/ 创建 / 查单条（经 axios，裸返回）；
- `apis/auth.ts` 新建：`POST /auth/login`（不带 token）。

---

## 模块结构

```
src/apis/
├── base.ts              ← 已完成（不动）
├── chat.ts              ← 【重写】仅 chatStreamUrl()
├── conversation.ts      ← 【新建】conversationApi.fetchList/fetchOne/create
└── auth.ts              ← 【新建】authApi.login
```

---

## 核心定义

### 1. `src/apis/chat.ts`（重写）

```ts
// 流式发送端点 URL 构造。POST /chat 走 HttpAgent（fetch+SSE），不经 axios。
// 决策依据：ADR-003 §8、ADR-004 §7。
import { API_BASE_URL } from './base';

const CHAT_PATHS = {
  /** ag-ui 流式入口（单端点，threadId 在 body，路径不含 conversationId） */
  chat: '/chat',
} as const;

const chatApi = {
  /**
   * 构造 POST /chat 流式端点完整 URL（供 HttpAgent 直接 fetch+SSE 消费）。
   * 鉴权头由 services/chat.ts 构造 HttpAgent 时注入，此处只管 URL。
   */
  chatStreamUrl(): string {
    return `${API_BASE_URL}${CHAT_PATHS.chat}`;
  },
};

export { chatApi, CHAT_PATHS };
```

> **已移除**（后端无对应接口）：`fetchConversationList` / `fetchMessages` / `createConversation` / `deleteConversation` / `stopGenerate` / `messagesStreamUrl(id)`。
> 会话类 CRUD 迁移到 `apis/conversation.ts`。

### 2. `src/apis/conversation.ts`（新建）

```ts
// 会话接口路径声明：列表（分页）/ 创建 / 查单条。经 axios，后端裸返回（无 ApiResponse 包装）。
// 决策依据：ADR-003 §4/§5/§7。
import type {
  Conversation,
  CreateConversationRequest,
} from '@/schemas/chat';
import type { PaginatedResult } from '@/schemas/common';
import { http } from './base';

const CONVERSATION_PATHS = {
  list: '/conversation/list',
  create: '/conversation/create',
  one: (id: string) => `/conversation/${id}`,
} as const;

/** 列表查询参数（openapi GET /conversation/list） */
interface FetchListParams {
  page?: number;       // 页码从 1 开始
  per_page?: number;   // 1-200
  user_id?: string;    // 可选过滤
}

const conversationApi = {
  /**
   * 分页查询会话列表。返回 PaginatedResult<Conversation>。
   * 数据边界防御：items 非数组时降级为空数组（防 SPA fallback HTML 崩溃 .map）。
   */
  fetchList(params?: FetchListParams): Promise<PaginatedResult<Conversation>> {
    return http
      .get<PaginatedResult<Conversation>>(CONVERSATION_PATHS.list, { params })
      .then((r) => ({
        items: Array.isArray(r.data?.items) ? r.data.items : [],
        total: r.data?.total ?? 0,
        page: r.data?.page ?? 0,
        per_page: r.data?.per_page ?? 0,
        total_pages: r.data?.total_pages ?? 0,
      }));
  },

  /** 查询单条会话 */
  fetchOne(id: string): Promise<Conversation> {
    return http.get<Conversation>(CONVERSATION_PATHS.one(id)).then((r) => r.data);
  },

  /** 创建会话（title + model 必填） */
  create(req: CreateConversationRequest): Promise<Conversation> {
    return http.post<Conversation>(CONVERSATION_PATHS.create, req).then((r) => r.data);
  },
};

export { conversationApi, CONVERSATION_PATHS };
export type { FetchListParams };
```

### 3. `src/apis/auth.ts`（新建）

```ts
// 登录接口路径声明：POST /auth/login。后端裸返回 LoginResponse（无包装）。
// 登录请求不带 Authorization（登录前 localStorage 无 token，请求拦截器天然不加）。
// 决策依据：ADR-004 §2。
import type { LoginRequest, LoginResponse } from '@/schemas/auth';
import { http } from './base';

const AUTH_PATHS = {
  login: '/auth/login',
} as const;

const authApi = {
  /** 登录：校验密码并签发 JWT。失败由 axios 拦截器规范化为 Error 上抛。 */
  login(req: LoginRequest): Promise<LoginResponse> {
    return http.post<LoginResponse>(AUTH_PATHS.login, req).then((r) => r.data);
  },
};

export { authApi, AUTH_PATHS };
```

---

## 调用关系

```
apis/base.ts (http, API_BASE_URL)  ← 已完成
        │
        ├──► apis/chat.ts          chatStreamUrl() 借 API_BASE_URL
        ├──► apis/conversation.ts  fetchList/fetchOne/create 借 http
        └──► apis/auth.ts          login 借 http

下游消费者（后续步骤）：
  services/chat.ts   ← apis/chat.ts (chatStreamUrl) + apis/conversation.ts
  services/auth.ts   ← apis/auth.ts
```

请求鉴权流向（axios 路径，token 注入已在 `apis/base.ts` 完成）：

```
业务调用 conversationApi.fetchList()
   └─► http.get(...) 
         └─► 请求拦截器读 localStorage token → 注入 Authorization: Bearer <token>
               └─► 后端 /conversation/list
                     └─► 401 则响应拦截器登出跳 /login（已在 base.ts 实现）
```

---

## 设计要点

1. **`apis/chat.ts` 彻底瘦身**：旧文件把会话 CRUD + 流式 URL 混在一起且引用了已删除的类型，是编译红的主因。重写后它只负责一件事——构造 `POST /chat` 的 URL，职责单一且无 axios 依赖（流式走 fetch+SSE）。
2. **会话 CRUD 单独成文件 `apis/conversation.ts`**：后端路径族是 `/conversation/*`（与 `/chat` 流式端点不同域），分文件让路径常量与职责清晰，后续补 DELETE / PUT 也不污染 chat。
3. **`fetchList` 返回结构守卫**：openapi 的 `PaginatedResult.items` 是泛型 `$ref: Vec`，运行时可能是任意 JSON；用 `Array.isArray` 守卫 `items`，对其余数值字段用 `?? 0` 兜底，避免脏数据让 store / List 组件崩溃（沿用旧代码的数据边界防御惯例）。
4. **`authApi.login` 不带 token 是天然的**：登录前 localStorage 无 token，`apis/base.ts` 请求拦截器「有则加、无则不加」，登录请求天然不带 Authorization，无需特判。
5. **路径常量集中**：每个 apis 文件持自己的 `*_PATHS` 常量对象，后端路径变更只改一处；与既有 `apis/base.ts` 的「可配置项不散落」原则一致。
6. **不在 apis 层做字段映射**：schemas 已 snake_case 直连后端，apis 只做 `.then((r) => r.data)` 解包 + 结构守卫，零映射样板（ADR-003 §3）。
