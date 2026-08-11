# 步骤 04：stores 状态管理

> 文件：`src/stores/chat.ts`
> 依赖：[步骤 03](./03-services.md)（chatService）、[步骤 01](./01-schemas.md)（schemas）

---

## 目标

用 Zustand 管理 chat 业务状态：会话列表 / 当前会话 / 持久化历史消息 / loading 标志，暴露 `init` / `selectConversation` / `createConversation` / `removeConversation` 动作。**不持有运行中流式状态**（`generating` / 逐字副本归 `FAiChat` 组件）。

---

## 模块结构

```
src/stores/
└── chat.ts    ← useChatStore：Zustand store（state + actions）
```

---

## 核心定义

### `src/stores/chat.ts`

```ts
import { create } from 'zustand';
import type { Conversation, ChatMessage } from '@/schemas/chat';
import { chatService } from '@/services/chat';

// ════════════════════════════════════════════
// state 与 actions 接口
// ════════════════════════════════════════════

interface ChatState {
  // ── 业务数据（持久化语义，非流式运行态）──
  /** 会话列表 */
  conversations: Conversation[];
  /** 当前激活会话 ID */
  activeConversationId: string | null;
  /** 当前会话的持久化历史消息（加载自后端，非运行中逐字副本） */
  messages: ChatMessage[];
  // ── loading 标志 ──
  loadingConversations: boolean;
  loadingMessages: boolean;

  // ── 动作 ──
  /** 挂载时调用：加载会话列表，默认选中首个 */
  init: () => Promise<void>;
  /** 切换会话：清旧消息、置 loading、加载新会话消息 */
  selectConversation: (id: string) => Promise<void>;
  /** 新建会话：创建后选中 */
  createConversation: () => Promise<void>;
  /** 删除会话：删除后重选激活项 */
  removeConversation: (id: string) => Promise<void>;
}

// ════════════════════════════════════════════
// store 实现
// ════════════════════════════════════════════

const useChatStore = create<ChatState>()((set, get) => ({
  conversations: [],
  activeConversationId: null,
  messages: [],
  loadingConversations: false,
  loadingMessages: false,

  async init() {
    set({ loadingConversations: true });
    try {
      const conversations = await chatService.listConversations();
      const firstId = conversations[0]?.id ?? null;
      set({ conversations, activeConversationId: firstId });
      if (firstId) {
        await get().selectConversation(firstId);
      }
    } finally {
      set({ loadingConversations: false });
    }
  },

  async selectConversation(id) {
    set({ activeConversationId: id, messages: [], loadingMessages: true });
    try {
      const messages = await chatService.getMessages(id);
      // 切换竞态保护：仅当仍是当前激活会话时写入
      if (get().activeConversationId === id) {
        set({ messages });
      }
    } finally {
      if (get().activeConversationId === id) {
        set({ loadingMessages: false });
      }
    }
  },

  async createConversation() {
    const conv = await chatService.createConversation();
    set((s) => ({
      conversations: [conv, ...s.conversations],
      activeConversationId: conv.id,
      messages: [],
    }));
    // 新会话无历史，直接置空 messages，不触发加载
  },

  async removeConversation(id) {
    await chatService.removeConversation(id);
    const remaining = get().conversations.filter((c) => c.id !== id);
    const wasActive = get().activeConversationId === id;
    set({ conversations: remaining });
    if (wasActive) {
      // 删除当前激活项：重选首个或进入空态
      const next = remaining[0]?.id ?? null;
      set({ activeConversationId: next, messages: [] });
      if (next) {
        await get().selectConversation(next);
      }
    }
  },
}));

export { useChatStore };
export type { ChatState };
```

---

## 调用关系

```
schemas/chat.ts ──┐
services/chat.ts ─┤
                  ▼
          stores/chat.ts (useChatStore)
                  │
                  ▼
          pages/chat/index.tsx
          （消费 state + 调用 actions）

动作 → service 转调：
  init()              → chatService.listConversations() + selectConversation(first)
  selectConversation  → chatService.getMessages(id)
  createConversation  → chatService.createConversation()
  removeConversation  → chatService.removeConversation(id)
```

---

## 设计要点

1. **不含流式状态**：`generating` / 逐字副本不进 store（归 `FAiChat`）。store 只持有「业务侧单一数据源」——会话列表 / 当前会话 / 持久化历史。这是 ADR-002 落地的核心边界，避免 store 与组件状态机双写冲突。
2. **切换竞态保护**：`selectConversation` 加载消息后校验 `activeConversationId === id` 才写入，防止快速切换会话时旧请求覆盖新会话消息。
3. **删除后重选激活项**：删除当前激活会话后自动选首个或进入空态，保证页面始终有有效激活项（契约边界条件）。
4. **createConversation 不触发加载**：新会话无历史，直接置空 `messages`、置 `activeConversationId`，跳过 `selectConversation` 的网络请求，体验更即时。
5. **错误由调用方处理**：store 动作内不 try-catch（网络错误已由 axios 规范化），异常冒泡到 pages 的调用处（如 `init()` 的 onClick / useEffect），由 pages 决定是否 Toast 提示。`finally` 只复位 loading，不吞错误。
6. **不 import components / pages**：store 严格只依赖 services + schemas（红线），无 UI 耦合，可独立单测（mock `chatService`）。
