// chat 状态管理：会话列表 / 当前会话（高亮 + 挂载 key 分离）/ 历史消息 / loading 标志 + 动作。
// 不持有运行中流式状态（归 FAiChat 组件）。
// 决策依据：ADR-003 §6、ADR-006（草稿态 / registerConversation / refreshMessages）、spec/chat.md。
import { create } from 'zustand';
import type { Conversation, MessageRecord } from '@/schemas/chat';
import type { PaginatedResult } from '@/schemas/common';
import { chatService } from '@/services/chat';

interface ChatState {
  /** 会话列表（首屏首页） */
  conversations: Conversation[];
  /** 会话列表高亮（registerConversation 后指向新建会话） */
  activeConversationId: string | null;
  /** 对话区当前挂载的会话 key（null = 草稿态）；registerConversation 不更新它（避免重挂载丢流） */
  chatKey: string | null;
  /** 列表加载标志 */
  loadingConversations: boolean;
  /** 当前会话的历史消息（切换会话时加载；新会话为空数组） */
  messages: MessageRecord[];
  /** 历史消息加载标志（pages 据此控制 FAiChat 渲染时机） */
  loadingMessages: boolean;

  /** 挂载时调用：加载会话列表，默认选中首个（若有）并加载其历史消息 */
  loadConversations: () => Promise<void>;
  /** 切换激活会话：切 id + chatKey + 加载该会话历史消息 */
  selectConversation: (id: string) => Promise<void>;
  /** 草稿态：本地置 chatKey=null，零后端调用；真实创建推迟到首条消息（agent 惰性建会话，ADR-006 决策 1） */
  createConversation: () => void;
  /** 草稿惰性创建成功回调（由 pages 经 createAgent 的 onConversationCreated 注入） */
  registerConversation: (conv: Conversation) => void;
  /** run 终态后拉取该会话历史（补充决策 4）；防竞态守卫同 selectConversation */
  refreshMessages: (conversationId: string) => Promise<void>;
}

const useChatStore = create<ChatState>()((set, get) => ({
  conversations: [],
  activeConversationId: null,
  chatKey: null,
  loadingConversations: false,
  messages: [],
  loadingMessages: false,

  async loadConversations() {
    set({ loadingConversations: true });
    try {
      const result: PaginatedResult<Conversation> = await chatService.listConversations();
      const conversations = result.items;
      const firstId = conversations[0]?.id ?? null;
      set({ conversations, activeConversationId: firstId, chatKey: firstId, messages: [] });
      // 默认选中首个会话时加载其历史消息
      if (firstId) {
        await get().selectConversation(firstId);
      }
    } finally {
      set({ loadingConversations: false });
    }
  },

  async selectConversation(id) {
    // 先切激活态 + 挂载 key 并清空旧消息，再异步加载新会话历史
    set({ activeConversationId: id, chatKey: id, messages: [], loadingMessages: true });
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

  /**
   * 草稿态：点「新建会话」零后端调用（ADR-006 决策 1：不再调 chatService.createConversation，避免空会话）。
   * 真实创建推迟到首条消息（agent 惰性建会话 → registerConversation 挂列表）。
   */
  createConversation() {
    set({ activeConversationId: null, chatKey: null, messages: [], loadingMessages: false });
  },

  /**
   * 草稿惰性创建成功回调：列表前置 + 高亮新会话；chatKey 保持草稿态（对话区不重挂载，首轮流式不丢）。
   * ⚠️ 不重置 messages / 不重建引用：草稿态 messages 本就为 []，且 pages 的
   *    syncedMessages={adaptMessages(messages)}（memo 依赖 [messages]）会随引用变化
   *    触发 hook「整体替换内部 chats」——若在此重置为新 []，首轮流式展示会被清空。
   *    （终态刷新路径由 refreshMessages 写入新引用，届时替换是预期的收敛动作。）
   */
  registerConversation(conv: Conversation) {
    set((s) => ({
      conversations: [conv, ...s.conversations],
      activeConversationId: conv.id, // 列表高亮新会话
      chatKey: s.chatKey, // 对话区保持草稿会话，不重挂载（首轮流式不丢）
      loadingMessages: false,
    }));
  },

  /**
   * run 终态后拉取该会话历史做权威刷新（补充决策 4）。
   * 防竞态：仅当仍是该会话（activeConversationId 未变）时写入；终态刷新不置 loadingMessages（避免闪烁）。
   * 刷新失败保持现状（流式展示仍在），不阻塞。
   */
  async refreshMessages(conversationId) {
    try {
      const result = await chatService.listMessages(conversationId);
      if (get().activeConversationId === conversationId) {
        set({ messages: result.items });
      }
    } catch {
      // 刷新失败保持现状，不阻塞
    }
  },
}));

export { useChatStore };
export type { ChatState };
