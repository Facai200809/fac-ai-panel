// chat 状态管理：会话列表 / 当前会话 / 历史消息 / loading 标志 + 动作。
// 不持有运行中流式状态（归 FAiChat 组件）。
// 决策依据：ADR-003 §6、spec/chat.md。
import { create } from 'zustand';
import type { Conversation, MessageRecord } from '@/schemas/chat';
import type { PaginatedResult } from '@/schemas/common';
import { chatService } from '@/services/chat';

interface ChatState {
  /** 会话列表（首屏首页） */
  conversations: Conversation[];
  /** 当前激活会话 ID */
  activeConversationId: string | null;
  /** 列表加载标志 */
  loadingConversations: boolean;
  /** 当前会话的历史消息（切换会话时加载；新会话为空数组） */
  messages: MessageRecord[];
  /** 历史消息加载标志（pages 据此控制 FAiChat 渲染时机） */
  loadingMessages: boolean;

  /** 挂载时调用：加载会话列表，默认选中首个（若有）并加载其历史消息 */
  loadConversations: () => Promise<void>;
  /** 切换激活会话：切 id + 加载该会话历史消息 */
  selectConversation: (id: string) => Promise<void>;
  /** 新建会话：创建后前置并选中（无历史消息） */
  createConversation: () => Promise<void>;
}

const useChatStore = create<ChatState>()((set, get) => ({
  conversations: [],
  activeConversationId: null,
  loadingConversations: false,
  messages: [],
  loadingMessages: false,

  async loadConversations() {
    set({ loadingConversations: true });
    try {
      const result: PaginatedResult<Conversation> = await chatService.listConversations();
      const conversations = result.items;
      const firstId = conversations[0]?.id ?? null;
      set({ conversations, activeConversationId: firstId, messages: [] });
      // 默认选中首个会话时加载其历史消息
      if (firstId) {
        await get().selectConversation(firstId);
      }
    } finally {
      set({ loadingConversations: false });
    }
  },

  async selectConversation(id) {
    // 先切激活态并清空旧消息，再异步加载新会话历史
    set({ activeConversationId: id, messages: [], loadingMessages: true });
    try {
      const result = await chatService.listMessages(id);
      // 防竞态：仅在 activeConversationId 未变时写入
      if (get().activeConversationId === id) {
        set({ messages: result.items, loadingMessages: false });
      }
    } catch {
      // 加载失败保持空消息，不阻塞会话切换
      if (get().activeConversationId === id) {
        set({ messages: [], loadingMessages: false });
      }
    }
  },

  async createConversation() {
    const conv = await chatService.createConversation();
    set((s) => ({
      conversations: [conv, ...s.conversations],
      activeConversationId: conv.id,
      messages: [],
      loadingMessages: false,
    }));
  },
}));

export { useChatStore };
export type { ChatState };
