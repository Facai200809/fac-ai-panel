# 步骤 03：stores 层（重写 chat + 新建 auth）

> 文件：`src/stores/chat.ts`（重写）、`src/stores/auth.ts`（新建）
> 依赖：[步骤 02](./02-services.md)（services 层）

---

## 目标

- 重写 `stores/chat.ts`：移除 `messages` / `loadingMessages` / `selectConversation`(加载历史) / `removeConversation`；只持有 `conversations` / `activeConversationId` / `loadingConversations`。
- 新建 `stores/auth.ts`（`useAuthStore`）：登录态单一真相源，`token` / `user` / `isAuthenticated`（派生）+ `login` / `logout` / `bootstrap`，持久化到 localStorage。

---

## 模块结构

```
src/stores/
├── base.ts              ← 空文件（不动）
├── chat.ts              ← 【重写】去 messages，会话列表/切换/新建
└── auth.ts              ← 【新建】token/user/isAuthenticated + login/logout/bootstrap
```

---

## 核心定义

### 1. `src/stores/chat.ts`（重写）

```ts
// chat 状态管理：会话列表 / 当前会话 / loading 标志 + 动作。
// 不持有持久化历史消息（后端本批无接口）、不持有运行中流式状态（归 FAiChat 组件）。
// 决策依据：ADR-003 §6、spec/chat.md。
import { create } from 'zustand';
import type { Conversation } from '@/schemas/chat';
import type { PaginatedResult } from '@/schemas/common';
import { chatService } from '@/services/chat';

interface ChatState {
  /** 会话列表（首屏首页） */
  conversations: Conversation[];
  /** 当前激活会话 ID */
  activeConversationId: string | null;
  /** 列表加载标志 */
  loadingConversations: boolean;

  /** 挂载时调用：加载会话列表，默认选中首个（若有） */
  loadConversations: () => Promise<void>;
  /** 切换激活会话（仅切 id，不加载历史——后端本批无历史接口，对话区从空白开始） */
  selectConversation: (id: string) => void;
  /** 新建会话：创建后前置并选中 */
  createConversation: () => Promise<void>;
}

const useChatStore = create<ChatState>()((set, get) => ({
  conversations: [],
  activeConversationId: null,
  loadingConversations: false,

  async loadConversations() {
    set({ loadingConversations: true });
    try {
      const result: PaginatedResult<Conversation> = await chatService.listConversations();
      const conversations = result.items;
      set({
        conversations,
        activeConversationId: conversations[0]?.id ?? null,
      });
    } finally {
      set({ loadingConversations: false });
    }
  },

  selectConversation(id) {
    // 仅切激活态；对话区由 FAiChat key={id} 重挂载，从空白对话开始
    set({ activeConversationId: id });
  },

  async createConversation() {
    const conv = await chatService.createConversation();
    set((s) => ({
      conversations: [conv, ...s.conversations],
      activeConversationId: conv.id,
    }));
  },
}));

export { useChatStore };
export type { ChatState };
```

> **已移除**：`messages` / `loadingMessages` / `selectConversation`(异步加载历史) / `removeConversation`。
> **`selectConversation` 由异步变同步**：不再加载历史消息，只切 id（FAiChat 用 key 重挂载实现「从空白开始」）。

### 2. `src/stores/auth.ts`（新建）

```ts
// auth 状态管理：登录态单一真相源。token/user 持久化到 localStorage（key 前缀 fac_ai_panel_）。
// bootstrap() 同步从 localStorage 恢复（App.tsx 挂载调一次，避免刷新闪烁跳登录）。
// 决策依据：ADR-004 §1/§4。
import { create } from 'zustand';
import type { User, LoginRequest, LoginResponse } from '@/schemas/auth';
import { AUTH_TOKEN_KEY, AUTH_USER_KEY } from '@/schemas/auth';
import { authService } from '@/services/auth';

interface AuthState {
  /** JWT token（null 表示未登录） */
  token: string | null;
  /** 当前用户（公开字段，不含 password） */
  user: User | null;
  /** 是否已登录（派生：token 非空） */
  isAuthenticated: boolean;

  /** 登录：调 service → 成功写 localStorage + 更新 state；失败 throw */
  login: (credentials: LoginRequest) => Promise<void>;
  /** 登出：清 localStorage + 重置 state */
  logout: () => void;
  /** 启动时从 localStorage 同步恢复登录态（App 挂载调一次） */
  bootstrap: () => void;
}

/** 把 user 对象写入 localStorage（JSON 序列化） */
function persistAuth(token: string, user: User): void {
  localStorage.setItem(AUTH_TOKEN_KEY, token);
  localStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));
}

/** 清除 localStorage 的 token / user */
function clearAuth(): void {
  localStorage.removeItem(AUTH_TOKEN_KEY);
  localStorage.removeItem(AUTH_USER_KEY);
}

/** 从 localStorage 同步读取 token / user（user 解析失败降级为 null） */
function readPersisted(): { token: string | null; user: User | null } {
  const token = localStorage.getItem(AUTH_TOKEN_KEY);
  const userRaw = localStorage.getItem(AUTH_USER_KEY);
  if (!token || !userRaw) return { token: null, user: null };
  try {
    const user = JSON.parse(userRaw) as User;
    return { token, user };
  } catch {
    // user JSON 损坏：视为未登录，清残留
    clearAuth();
    return { token: null, user: null };
  }
}

const useAuthStore = create<AuthState>()((set) => ({
  token: null,
  user: null,
  isAuthenticated: false,

  async login(credentials) {
    const res: LoginResponse = await authService.login(credentials);
    persistAuth(res.token, res.user);
    set({ token: res.token, user: res.user, isAuthenticated: true });
  },

  logout() {
    clearAuth();
    set({ token: null, user: null, isAuthenticated: false });
  },

  bootstrap() {
    const { token, user } = readPersisted();
    set({ token, user, isAuthenticated: !!token });
  },
}));

export { useAuthStore };
export type { AuthState };
```

---

## 调用关系

```
services/chat.ts                       ← 步骤 02
services/auth.ts                       ← 步骤 02
        │
        ├──► stores/chat.ts
        │      ├─ loadConversations ─► chatService.listConversations → PaginatedResult.items
        │      ├─ selectConversation ─► 仅 set activeConversationId（同步）
        │      └─ createConversation ─► chatService.createConversation → Conversation
        │
        └──► stores/auth.ts
               ├─ login    ─► authService.login → 写 localStorage + set
               ├─ logout   ─► 清 localStorage + set
               └─ bootstrap ─► 同步读 localStorage + set

localStorage (fac_ai_panel_token / fac_ai_panel_user)
   ▲──────── stores/auth.ts 写入 / 读取
   │
   └──────── apis/base.ts 拦截器读取 token（注入 Authorization / 401 清除）
            （base.ts 不依赖 store，直接读 localStorage，避免循环依赖）

下游消费者（后续步骤）：
  pages/chat/    ← useChatStore + useAuthStore.token（注入 createAgent）
  pages/login/   ← useAuthStore.login
  router/RequireAuth ← useAuthStore.isAuthenticated
  App.tsx        ← useAuthStore.bootstrap()
```

---

## 设计要点

1. **`isAuthenticated` 作为派生字段显式存储**：理论上可由 `token !== null` 派生，但显式存储让组件订阅更直观（`const { isAuthenticated } = useAuthStore()`），且 bootstrap / login / logout 三处入口统一维护该字段，避免「派生计算散落」。所有 state 变更处同步更新 `isAuthenticated`。
2. **`bootstrap()` 同步而非异步**：localStorage API 本身是同步的，bootstrap 直接读 + set，无 Promise。App.tsx 挂载时调用，RouterProvider 渲染前 store 已是最终态——避免「刷新瞬间 isAuthenticated=false → RequireAuth 跳 /login → bootstrap 完成」的闪烁（ADR-004 负面后果 §3 的缓解）。
3. **`selectConversation` 改同步 + 不加载历史**：这是 ADR-003 §6 的直接落地。旧的异步 selectConversation 会加载历史消息，但后端本批 `/conversation/{id}` 不含 messages；新实现只切 id，对话区靠 `<FAiChat key={activeConversationId} />` 重挂载从空白开始。连续对话上下文由后端 agent run 时按 threadId 重建。
4. **localStorage 读写集中在 auth-store**：token / user 的持久化与恢复全在 `stores/auth.ts`，service 不碰 localStorage（保持可单测）。`apis/base.ts` 虽然也读 localStorage（拦截器注入 token / 401 清除），但那是「axios 层的横切关注点」，不经 store 是为避免 `apis → stores` 反向依赖（ADR-004 §3）。两条路径读写同一份 localStorage，key 常量来自 `schemas/auth.ts` 单一来源。
5. **`user` JSON 解析容错**：readPersisted 用 try/catch 守护 JSON.parse，损坏时清残留 + 视为未登录，不让脏数据让组件崩溃（遵循 coding-rule 的「边界做结构守卫」）。
6. **移除 `removeConversation`**：后端无 DELETE 接口；store 不保留该动作，page 也移除对应删除入口（历史 List 的「删除」extra）。
