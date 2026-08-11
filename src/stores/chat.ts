// chat 状态管理：会话列表 / 当前会话 / 持久化历史消息 / loading 标志 + 动作。
// 不持有运行中流式状态（generating / 逐字副本归 FAiChat 组件，ADR-002 落地）。
import { create } from 'zustand';
import type { Conversation, ChatMessage } from '@/schemas/chat';
import { chatService } from '@/services/chat';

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
  loadConversations: () => Promise<void>;
  /** 切换会话：清旧消息、置 loading、加载新会话消息 */
  selectConversation: (id: string) => Promise<void>;
  /** 新建会话：创建后选中 */
  createConversation: () => Promise<void>;
  /** 删除会话：删除后重选激活项 */
  removeConversation: (id: string) => Promise<void>;
}

const useChatStore = create<ChatState>()((set, get) => ({
  conversations: [],
  activeConversationId: null,
  messages: [],
  loadingConversations: false,
  loadingMessages: false,

  async loadConversations() {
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
