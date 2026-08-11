# 步骤 02：services 层（重写 chat + 新建 auth）

> 文件：`src/services/chat.ts`（重写）、`src/services/auth.ts`（新建）
> 依赖：[步骤 01](./01-apis.md)（apis 层）

---

## 目标

重写 `services/chat.ts`：去掉已废弃的 `getMessages` / `removeConversation` / `stopGeneration`，`createAgent` 加 `token` 参数注入 `HttpAgent` 鉴权头；新建 `services/auth.ts`：仅 `login`，不持有状态、不写 localStorage。

---

## 模块结构

```
src/services/
├── base.ts              ← 空文件（不动）
├── chat.ts              ← 【重写】listConversations/createConversation/getConversation/createAgent(id, token)
└── auth.ts              ← 【新建】authService.login
```

---

## 核心定义

### 1. `src/services/chat.ts`（重写）

```ts
// chat 业务编排：会话列表/创建/查单条（转调 apis）+ createAgent(id, token) 构造 HttpAgent。
// service 只负责「业务编排」与「构造可用 agent」，不感知 ag-ui 事件内容（事件归 FAiChat），
// 也不读 auth-store（token 由 pages 注入，保持可单测）。决策依据：ADR-003、ADR-004 §5/§7。
import { HttpAgent } from '@ag-ui/client';
import type { AbstractAgent } from '@ag-ui/client';
import type {
  Conversation,
  CreateConversationRequest,
} from '@/schemas/chat';
import type { PaginatedResult } from '@/schemas/common';
import { chatApi } from '@/apis/chat';
import { conversationApi } from '@/apis/conversation';

/** 默认模型（后端 createConversation 必填 model，前端给默认值，后续接入模型选择 UI 后改显式传入） */
const DEFAULT_MODEL = 'gpt-4o-mini';

/** 列表查询参数（透传给 apis/conversation.ts） */
interface ListConversationsParams {
  page?: number;
  per_page?: number;
}

const chatService = {
  /**
   * 会话列表（分页）。首屏取首页（page=1，per_page 默认 50）。
   * 返回 PaginatedResult<Conversation>，store 持有 items。
   */
  async listConversations(params?: ListConversationsParams): Promise<PaginatedResult<Conversation>> {
    return conversationApi.fetchList({
      page: params?.page ?? 1,
      per_page: params?.per_page ?? 50,
    });
  },

  /** 查询单条会话 */
  async getConversation(id: string): Promise<Conversation> {
    return conversationApi.fetchOne(id);
  },

  /**
   * 新建会话。后端 title + model 必填：
   * - title 缺省给默认值「新会话」+ 时间戳
   * - model 缺省取 DEFAULT_MODEL
   * 调用方（store）也可显式传入完整 req 覆盖默认。
   */
  async createConversation(req?: Partial<CreateConversationRequest>): Promise<Conversation> {
    const payload: CreateConversationRequest = {
      title: req?.title ?? `新会话 ${Date.now()}`,
      model: req?.model ?? DEFAULT_MODEL,
      ...(req?.system_prompt !== undefined ? { system_prompt: req.system_prompt } : {}),
    };
    return conversationApi.create(payload);
  },

  /**
   * 构造并返回 AbstractAgent（HttpAgent），封装 POST /chat 流式端点 + 鉴权。
   *
   * - url：chatApi.chatStreamUrl()（POST /chat，SSE + ag-ui 事件流）
   * - threadId：会话 ID（= conversation_id 十进制字符串），透传给 ag-ui 上下文
   * - headers：注入 Authorization: Bearer <token>（token 由 pages 从 auth-store 取传入；
   *   HttpAgent 不走 axios，故鉴权头在此显式注入，不复用 axios 拦截器）
   *
   * pages 拿到 agent 后注入 FAiChat，由组件内部 runAgent 订阅事件。
   * service 不感知事件内容，只负责「构造可用 agent + 鉴权」。
   *
   * @ag-ui/client@0.0.57
   */
  createAgent(conversationId: string, token: string): AbstractAgent {
    return new HttpAgent({
      url: chatApi.chatStreamUrl(),
      threadId: conversationId,
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
  },
};

export { chatService };
export { DEFAULT_MODEL };
export type { ListConversationsParams };
```

> **已移除**（后端无对应接口）：`getMessages` / `stopGeneration` / `removeConversation`。

### 2. `src/services/auth.ts`（新建）

```ts
// auth 业务编排：login 转调 apis。service 不持有状态、不读写 localStorage（持久化归 store），
// 保持无状态 / 可单测。决策依据：ADR-004 §4。
import type { LoginRequest, LoginResponse } from '@/schemas/auth';
import { authApi } from '@/apis/auth';

const authService = {
  /**
   * 登录：调 authApi.login，返回 LoginResponse。
   * 失败由 axios 拦截器规范化为 Error 上抛（业务层不 try-catch 网络错误）。
   * **不**写 localStorage、**不**改 store——持久化与状态归 stores/auth.ts。
   */
  async login(credentials: LoginRequest): Promise<LoginResponse> {
    return authApi.login(credentials);
  },
};

export { authService };
```

---

## 调用关系

```
apis/chat.ts (chatStreamUrl)          ← 步骤 01
apis/conversation.ts (fetchList/...)  ← 步骤 01
apis/auth.ts (login)                  ← 步骤 01
        │
        ├──► services/chat.ts
        │      ├─ listConversations ─► conversationApi.fetchList
        │      ├─ getConversation  ─► conversationApi.fetchOne
        │      ├─ createConversation ─► conversationApi.create
        │      └─ createAgent(id, token) ─► new HttpAgent({ url: chatStreamUrl(), threadId, headers })
        │
        └──► services/auth.ts
               └─ login(credentials) ─► authApi.login

下游消费者（后续步骤）：
  stores/chat.ts ← services/chat.ts
  stores/auth.ts ← services/auth.ts
```

流式鉴权流向（HttpAgent 路径，独立于 axios 拦截器）：

```
pages/chat/index.tsx
  const token = useAuthStore.token
  const agent = chatService.createAgent(activeConversationId, token)
        └─► new HttpAgent({ url, threadId, headers: { Authorization: Bearer <token> } })
              └─► FAiChat runAgent → fetch POST /chat（带 Authorization 头）→ SSE 事件流
```

---

## 设计要点

1. **`createAgent(id, token)` 是 ADR-004 §7 的核心**：HttpAgent 走 fetch+SSE 不经 axios，axios 的请求拦截器管不到它；因此 token 由 pages 从 auth-store 取，经 service 显式注入 `HttpAgent.headers`。链路：`useAuthStore.token → pages → chatService.createAgent → HttpAgent.headers`。
2. **service 不读 auth-store（保持可单测）**：若 service 直接 import stores/auth 会导致 `services → stores` 反向依赖（违反分层红线），且 service 变成有状态难单测。token 作为函数参数注入是最干净的边界。
3. **`createConversation` 给默认 title + model**：后端这两个字段必填（成本 / 轮次配额归属）；前端用 `Partial<CreateConversationRequest>` 接收并补默认值——title 用「新会话 + 时间戳」保唯一可读，model 用 `DEFAULT_MODEL` 常量（后续接模型选择 UI 后由 store/page 显式传入覆盖）。常量导出便于测试与复用。
4. **`listConversations` 首屏取首页**：`page=1, per_page=50` 是合理默认，满足「会话切换」主流程；返回 `PaginatedResult<Conversation>` 而非裸数组，让 store 持有 `items`（后续接「加载更多」时可扩展 total / page 字段，无需改签名）。
5. **移除 `getMessages` / `stopGeneration` / `removeConversation`**：后端本批无历史消息接口、无 stop 端点、无 DELETE；强行保留只会调用 404。停止生成由 `FAiChat` 经 `agent.abortRun()` 前端中断（fetch 中断），无需 service 介入。
6. **`authService.login` 极薄**：只做透传，所有「写 localStorage / 改 state」归 `stores/auth.ts` 的 `login()` 动作——分层清晰，service 可独立用 mock apis 单测。
