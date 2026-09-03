// chat 状态管理：会话列表 / 当前会话 / 历史消息 / loading 标志 + 动作。
// 不持有运行中流式状态（归 FAiChat 组件）。
// 决策依据：ADR-003 §6、ADR-006（草稿态）、spec/chat.md。
import { create } from 'zustand';
import type { Conversation, ConversationStatus, MessageRecord } from '@/schemas/chat';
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
  /** 当前选中产物路径（null = 未选中）；驱动 SideSheet 内容 */
  selectedArtifactPath: string | null;
  /** 产物预览 SideSheet 是否显示 */
  showArtifactPreview: boolean;

  /** 打开产物预览：选中路径 + 显示 SideSheet */
  openArtifactPreview: (path: string) => void;
  /** 关闭产物预览：仅置显隐 false（保留路径，便于重开定位） */
  closeArtifactPreview: () => void;

  /** 挂载时调用：加载会话列表，默认选中首个（若有）并加载其历史消息 */
  loadConversations: () => Promise<void>;
  /** 切换激活会话：切 id + 加载该会话历史消息 */
  selectConversation: (id: string) => Promise<void>;
  /** 草稿态：本地置 chatKey=null，零后端调用；真实创建推迟到首条消息（agent 惰性建会话） */
  createConversation: () => void;
  /** 草稿惰性创建成功回调（由 pages 经 createAgent 的 onConversationCreated 注入） */
  registerConversation: (conv: Conversation) => void;
  /** run 终态后拉取该会话历史（补充决策 4）；防竞态守卫同 selectConversation */
  refreshMessages: (conversationId: string) => Promise<void>;
  /**
   * 拉取单条会话并合并进列表（status 等字段可能因触发 run / 停止 / 回答与 run_finished / error 事件而变化，
   * 作为会话状态权威来源同步到列表）。已在列表中则原位替换；不在则前置追加（草稿建会话兜底）。
   */
  refreshConversation: (conversationId: string) => Promise<void>;
  /**
   * 本地乐观更新列表内某会话的 status（run_finished 后若后端尚未收口、权威刷新仍读到 running，
   * 前端以已知终态兜底回落，避免列表一直停在 running 转圈；不产生后端调用）。
   */
  syncConversationStatus: (conversationId: string, status: ConversationStatus) => void;
  /** 重命名会话（改列表内对应项 title） */
  renameConversation: (id: string, title: string) => Promise<void>;
  /** 更新会话绑定的模型：调后端 update 改 model_id，成功后在列表原位替换（模型选择器联动） */
  updateConversationModelId: (id: string, modelId: string) => Promise<void>;
  /** 删除会话：成功后移除列表；若删除的是当前会话则切到剩余首个，无则回草稿态 */
  deleteConversation: (id: string) => Promise<void>;
}

const useChatStore = create<ChatState>()((set, get) => ({
  conversations: [],
  activeConversationId: null,
  chatKey: null,
  loadingConversations: false,
  messages: [],
  loadingMessages: false,
  selectedArtifactPath: null,
  showArtifactPreview: false,

  async loadConversations() {
    set({ loadingConversations: true });
    try {
      // 2026-08-21: 进入页面默认开启新会话，不再默认选中首个会话
      const result: PaginatedResult<Conversation> = await chatService.listConversations();
      const conversations = result.items;
      // 只刷新列表；不再无条件清空 messages —— 否则切到别页再回来（chat 页 remount 触发本函数）时，
      // 已选中会话的 messages 会被清空 → 列表仍高亮但对话区落回草稿。
      set({ conversations });
      // 回页/刷新：若当前已有选中会话，恢复其消息，保证列表高亮与对话区指向一致；
      // 草稿态（active=null）则维持空消息，保持「新会话」语义。
      const currentActive = get().activeConversationId;
      if (currentActive) {
        await get().refreshMessages(currentActive);
      }
    } finally {
      set({ loadingConversations: false });
    }
  },

  async selectConversation(id) {
    // 先切激活态并清空旧消息，再异步加载新会话历史；同时重置产物预览（会话变化旧路径失效）
    set({
      activeConversationId: id,
      chatKey: id,
      messages: [],
      loadingMessages: true,
      selectedArtifactPath: null,
      showArtifactPreview: false,
    });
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

  // 草稿态：点「新建会话」零后端调用（ADR-006 决策 1：避免创建空会话）；真实创建推迟到首条消息
  createConversation() {
    set({
      activeConversationId: null,
      chatKey: null,
      messages: [],
      loadingMessages: false,
      selectedArtifactPath: null,
      showArtifactPreview: false,
    });
  },

  // 草稿惰性创建成功：列表前置 + 高亮；chatKey 保持草稿（null）→ 对话区不重挂载，保住首轮流式展示。
  // 注意：此处【不得】清空 messages —— 首条 run 若已结束（generating=false），空数组会被
  // use-ag-ui-chat 的 syncedJustChanged 整体替换进 UI，造成「新会话首次结束闪一帧草稿空态」；
  // 极端时序下 refreshMessages 回填不及还会卡在空态（bug1/2 根因）。
  registerConversation(conv) {
    set((s) => ({
      conversations: [conv, ...s.conversations],
      activeConversationId: conv.id,
      chatKey: s.chatKey,
      messages: s.messages,
      loadingMessages: false,
    }));
  },

  // run 终态后拉取该会话历史（补充决策 4）；不置 loadingMessages（避免终态刷新闪烁）。
  // 不更新 chatKey：draft 首轮流式完成后仍保持挂载（chatKey 不变），仅以消息内容整体替换展示
  async refreshMessages(conversationId) {
    try {
      const result = await chatService.listMessages(conversationId);
      // 防竞态：仅当仍是该会话（activeConversationId 未变）时写入
      if (get().activeConversationId === conversationId) {
        set({ messages: result.items });
      }
    } catch {
      // 刷新失败保持现状（流式展示仍在），不阻塞
    }
  },

  // 拉取单条会话同步到列表（status 权威来源）。失败保持旧状态不阻塞。
  async refreshConversation(conversationId) {
    try {
      const conv = await chatService.getConversation(conversationId);
      set((s) => ({
        conversations: s.conversations.some((c) => c.id === conv.id)
          ? s.conversations.map((c) => (c.id === conv.id ? { ...c, ...conv } : c))
          : [conv, ...s.conversations],
      }));
    } catch {
      // 单条刷新失败保持现状（列表仍显示旧 status），不阻塞
    }
  },

  // 本地乐观更新列表内某会话下 status（不做后端调用）
  syncConversationStatus(conversationId, status) {
    set((s) => ({
      conversations: s.conversations.map((c) => (c.id === conversationId ? { ...c, status } : c)),
    }));
  },

  // 重命名会话：后端更新成功后在列表原位替换 title
  async renameConversation(id, title) {
    const conv = await chatService.updateConversation(id, { title });
    set((s) => ({
      conversations: s.conversations.map((c) => (c.id === id ? { ...c, ...conv } : c)),
    }));
  },

  // 更新会话绑定模型：后端改 model_id 成功后在列表原位替换（不切换会话，模型选择器由 pages 联动选中）
  async updateConversationModelId(id, modelId) {
    const conv = await chatService.updateConversation(id, { model_id: modelId });
    set((s) => ({
      conversations: s.conversations.map((c) => (c.id === id ? { ...c, ...conv } : c)),
    }));
  },

  // 删除会话：后端删除成功后移除列表；若删的是当前会话则切到剩余首个，无则回草稿态（复用 createConversation 清空态）
  async deleteConversation(id) {
    await chatService.deleteConversation(id);
    const { conversations, activeConversationId } = get();
    const next = conversations.filter((c) => c.id !== id);
    set({ conversations: next });
    if (activeConversationId === id) {
      // 删除的是当前会话：重置产物预览（旧会话路径已失效）
      set({ selectedArtifactPath: null, showArtifactPreview: false });
      const first = next[0];
      if (first) {
        await get().selectConversation(first.id);
      } else {
        get().createConversation();
      }
    }
  },

  // 打开产物预览：选中路径 + 显示 SideSheet
  openArtifactPreview(path) {
    set({ selectedArtifactPath: path, showArtifactPreview: true });
  },

  // 关闭产物预览：仅置显隐 false，保留路径（重开同一产物可免重拉，fetch 由 path 驱动）
  closeArtifactPreview() {
    set({ showArtifactPreview: false });
  },
}));

export { useChatStore };
export type { ChatState };
