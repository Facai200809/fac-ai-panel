// useChatStore 动作测试：mock chatService，验证会话列表加载 / 切换（含历史消息加载）/ 新建。
// 关键变化：selectConversation 改异步，内部调 chatService.listMessages 加载历史消息。
import { describe, it, expect, vi, beforeEach } from 'vitest';

// mock chatService：所有方法用 vi.fn 占位，测试中按需配置返回值
vi.mock('@/services/chat', () => ({
  chatService: {
    listConversations: vi.fn(), // 返回 PaginatedResult<Conversation>
    getConversation: vi.fn(),
    listMessages: vi.fn(), // 返回 PaginatedResult<MessageRecord>
    createConversation: vi.fn(), // 返回 Conversation
    createAgent: vi.fn(),
    deleteConversation: vi.fn(),
    updateConversation: vi.fn(),
  },
}));

import { useChatStore } from '@/stores/chat';
import { chatService } from '@/services/chat';
import type { Conversation, MessageRecord } from '@/schemas/chat';
import type { PaginatedResult } from '@/schemas/common';

// 初始状态快照，每个 it 前重置
const INITIAL_STATE = {
  conversations: [],
  activeConversationId: null,
  chatKey: null,
  loadingConversations: false,
  messages: [],
  loadingMessages: false,
  selectedArtifactPath: null,
  showArtifactPreview: false,
};

/** 构造符合 Conversation schema（snake_case）的测试夹具 */
function makeConversation(id: string, title?: string): Conversation {
  return {
    id,
    tenant_id: 't1',
    user_id: 'u1',
    title: title ?? `会话 ${id}`,
    model_id: 'gpt-4o-mini',
    status: 'active',
    max_turns: 50,
    max_cost_usd: 1.0,
    total_turns: 0,
    total_cost_usd: 0,
    created_at: 1723334400000,
    updated_at: 1723334400000,
  };
}

/** 构造符合 MessageRecord schema（content 为 ContentBlock[]）的测试夹具 */
function makeMessage(id: string, role: string, text: string): MessageRecord {
  return {
    id,
    tenant_id: 't1',
    conversation_id: 'c1',
    role,
    content: [{ type: 'text', text }],
    created_at: 1723334400000,
    updated_at: 1723334400000,
  };
}

/** 把数组包装为分页结果（store 只消费 items） */
function makePage<T>(items: T[]): PaginatedResult<T> {
  return { items, total: items.length, page: 1, per_page: 50, total_pages: 1 };
}

describe('useChatStore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useChatStore.setState(INITIAL_STATE);
  });

  it('loadConversations 应加载首页会话列表、进入草稿态（不默认选中首个、不加载历史消息）', async () => {
    const convs = [makeConversation('c1'), makeConversation('c2')];
    vi.mocked(chatService.listConversations).mockResolvedValue(makePage(convs));
    const msgs = [makeMessage('m1', 'user', 'hello')];
    vi.mocked(chatService.listMessages).mockResolvedValue(makePage(msgs));

    await useChatStore.getState().loadConversations();

    const state = useChatStore.getState();
    expect(state.conversations).toEqual(convs);
    expect(state.activeConversationId).toBeNull();
    expect(state.chatKey).toBeNull();
    expect(state.loadingConversations).toBe(false);
    // 进入页面默认开启新会话，不再默认选中首个会话，故不加载历史消息
    expect(chatService.listMessages).not.toHaveBeenCalled();
    expect(state.messages).toEqual([]);
    expect(state.loadingMessages).toBe(false);
  });

  it('loadConversations 已选中会话时应恢复其消息、不落草稿（回页场景）', async () => {
    const convs = [makeConversation('c1'), makeConversation('c2')];
    vi.mocked(chatService.listConversations).mockResolvedValue(makePage(convs));
    const msgs = [makeMessage('m1', 'user', 'hello')];
    vi.mocked(chatService.listMessages).mockResolvedValue(makePage(msgs));
    // 模拟切页再回来：store 保留此前选中的会话（chatKey/active 仍在），但 messages 待恢复
    useChatStore.setState({ conversations: convs, activeConversationId: 'c2', chatKey: 'c2', messages: [] });

    await useChatStore.getState().loadConversations();

    const state = useChatStore.getState();
    expect(state.activeConversationId).toBe('c2');
    expect(state.chatKey).toBe('c2');
    expect(chatService.listMessages).toHaveBeenCalledWith('c2');
    // 消息被恢复 → 对话区不再落回草稿
    expect(state.messages).toEqual(msgs);
    expect(state.loadingConversations).toBe(false);
  });

  it('loadConversations 无会话时应保持 activeConversationId=null 且不加载消息', async () => {
    vi.mocked(chatService.listConversations).mockResolvedValue(makePage([]));

    await useChatStore.getState().loadConversations();

    const state = useChatStore.getState();
    expect(state.conversations).toEqual([]);
    expect(state.activeConversationId).toBeNull();
    expect(state.chatKey).toBeNull();
    expect(state.loadingConversations).toBe(false);
    expect(chatService.listMessages).not.toHaveBeenCalled();
  });

  it('selectConversation 应切激活会话并加载该会话历史消息', async () => {
    const msgs = [makeMessage('m1', 'user', 'hi'), makeMessage('m2', 'assistant', '你好')];
    vi.mocked(chatService.listMessages).mockResolvedValue(makePage(msgs));

    await useChatStore.getState().selectConversation('c2');

    const state = useChatStore.getState();
    expect(state.activeConversationId).toBe('c2');
    expect(state.chatKey).toBe('c2');
    expect(chatService.listMessages).toHaveBeenCalledWith('c2');
    expect(state.messages).toEqual(msgs);
    expect(state.loadingMessages).toBe(false);
  });

  it('selectConversation 加载消息失败时应保持空消息且不阻塞切换', async () => {
    vi.mocked(chatService.listMessages).mockRejectedValue(new Error('网络错误'));

    await useChatStore.getState().selectConversation('c3');

    const state = useChatStore.getState();
    expect(state.activeConversationId).toBe('c3');
    expect(state.chatKey).toBe('c3');
    expect(state.messages).toEqual([]);
    expect(state.loadingMessages).toBe(false);
  });

  it('createConversation 应进入草稿态：本地置 chatKey=null，零后端调用', async () => {
    const existing = makeConversation('c1');
    useChatStore.setState({ conversations: [existing], chatKey: 'c1', activeConversationId: 'c1' });

    useChatStore.getState().createConversation();

    const state = useChatStore.getState();
    expect(state.activeConversationId).toBeNull();
    expect(state.chatKey).toBeNull();
    expect(state.messages).toEqual([]);
    expect(state.loadingMessages).toBe(false);
    // 草稿态：真实创建推迟到首条消息（agent 惰性建会话），不触发后端调用
    expect(chatService.createConversation).not.toHaveBeenCalled();
    expect(chatService.listMessages).not.toHaveBeenCalled();
  });

  it('registerConversation 应前置新会话、列表高亮但 chatKey 保持草稿（不重挂载）', () => {
    const existing = makeConversation('c1');
    const draftMessages = [makeMessage('m1', 'user', '草稿首条')]; // 草稿首条流式已有内容
    useChatStore.setState({ conversations: [existing], messages: draftMessages });
    const newConv = makeConversation('c2', '新会话');

    useChatStore.getState().registerConversation(newConv);

    const state = useChatStore.getState();
    expect(state.conversations[0]).toEqual(newConv);
    expect(state.activeConversationId).toBe('c2');
    // 核心：chatKey 保持草稿（null）→ 对话区不重挂载，保住首轮流式
    expect(state.chatKey).toBeNull();
    // 不闪修复：保留现有 messages，而非清空 —— 首条 run 已结束（generating=false）时空数组
    // 会被 syncedJustChanged 整体替换进 UI，造成草稿空态闪烁/卡死（bug1/2）
    expect(state.messages).toEqual(draftMessages);
    expect(state.loadingMessages).toBe(false);
  });

  it('refreshMessages 应刷新该会话消息且不改 chatKey（终态刷新）', async () => {
    const msgs = [makeMessage('m1', 'user', 'hi')];
    vi.mocked(chatService.listMessages).mockResolvedValue(makePage(msgs));
    useChatStore.setState({ activeConversationId: 'c1', chatKey: 'c1' });

    await useChatStore.getState().refreshMessages('c1');

    const state = useChatStore.getState();
    expect(chatService.listMessages).toHaveBeenCalledWith('c1');
    expect(state.messages).toEqual(msgs);
    // 终态刷新不更新 chatKey（draft 首轮流式完成后保持挂载，仅以消息整体替换）
    expect(state.chatKey).toBe('c1');
    // 终态刷新不置 loadingMessages（避免闪烁）
    expect(state.loadingMessages).toBe(false);
  });

  it('refreshMessages 在 draft 草稿态刷新成功也不改 chatKey（不重挂载）', async () => {
    const msgs = [makeMessage('m1', 'user', 'hi')];
    vi.mocked(chatService.listMessages).mockResolvedValue(makePage(msgs));
    // draft 首条消息后：activeConversationId 已指向新会话，chatKey 仍为 null
    useChatStore.setState({ activeConversationId: 'c1', chatKey: null });

    await useChatStore.getState().refreshMessages('c1');

    const state = useChatStore.getState();
    expect(state.messages).toEqual(msgs);
    // 核心：chatKey 保持 null → FAiChat key 不变，首轮流式展示不被重新挂载
    expect(state.chatKey).toBeNull();
  });

  it('refreshMessages 在会话已切换（activeConversationId 变化）时应丢弃结果（防竞态）', async () => {
    const msgs = [makeMessage('m1', 'user', 'hi')];
    vi.mocked(chatService.listMessages).mockResolvedValue(makePage(msgs));
    useChatStore.setState({ activeConversationId: 'c1' });

    // 模拟刷新过程中用户切到 c9：listMessages 解析前 activeConversationId 已变
    vi.mocked(chatService.listMessages).mockImplementation(async () => {
      useChatStore.setState({ activeConversationId: 'c9', chatKey: 'c9' });
      return makePage(msgs);
    });

    await useChatStore.getState().refreshMessages('c1');

    const state = useChatStore.getState();
    // 守卫：结果不污染新会话的 messages
    expect(state.messages).toEqual([]);
    expect(state.chatKey).toBe('c9');
  });

  it('syncConversationStatus 应本地乐观更新列表中指定会话的 status（不产生后端调用）', () => {
    const c1 = makeConversation('c1');
    c1.status = 'running';
    const convs = [c1, makeConversation('c2')];
    useChatStore.setState({ conversations: convs });

    useChatStore.getState().syncConversationStatus('c1', 'completed');

    const state = useChatStore.getState();
    expect(state.conversations[0].status).toBe('completed');
    expect(state.conversations[1].status).toBe('active');
    expect(chatService.getConversation).not.toHaveBeenCalled();
  });

  // ── 产物预览状态（ADR-012 决策 3）──
  it('openArtifactPreview 应同时置选中路径与显隐为 true', () => {
    useChatStore.getState().openArtifactPreview('a.csv');
    const state = useChatStore.getState();
    expect(state.selectedArtifactPath).toBe('a.csv');
    expect(state.showArtifactPreview).toBe(true);
  });

  it('closeArtifactPreview 应关闭显隐但保留路径（重开同一产物可免重拉）', () => {
    useChatStore.getState().openArtifactPreview('a.csv');
    useChatStore.getState().closeArtifactPreview();
    const state = useChatStore.getState();
    expect(state.showArtifactPreview).toBe(false);
    expect(state.selectedArtifactPath).toBe('a.csv');
  });

  it('selectConversation 应重置产物预览状态（会话变化旧路径失效）', async () => {
    useChatStore.getState().openArtifactPreview('a.csv');
    vi.mocked(chatService.listMessages).mockResolvedValue(makePage([]));

    await useChatStore.getState().selectConversation('c2');

    const state = useChatStore.getState();
    expect(state.selectedArtifactPath).toBeNull();
    expect(state.showArtifactPreview).toBe(false);
  });

  it('createConversation 回草稿态应重置产物预览状态', () => {
    useChatStore.getState().openArtifactPreview('a.csv');

    useChatStore.getState().createConversation();

    const state = useChatStore.getState();
    expect(state.selectedArtifactPath).toBeNull();
    expect(state.showArtifactPreview).toBe(false);
  });

  it('deleteConversation 删除当前会话时应重置产物预览状态', async () => {
    const c1 = makeConversation('c1');
    useChatStore.setState({ conversations: [c1], activeConversationId: 'c1', chatKey: 'c1' });
    useChatStore.getState().openArtifactPreview('a.csv');
    vi.mocked(chatService.deleteConversation).mockResolvedValue(c1);
    vi.mocked(chatService.listMessages).mockResolvedValue(makePage([]));

    await useChatStore.getState().deleteConversation('c1');

    const state = useChatStore.getState();
    expect(state.selectedArtifactPath).toBeNull();
    expect(state.showArtifactPreview).toBe(false);
  });

  it('deleteConversation 删除非当前会话时应保留产物预览状态', async () => {
    const c1 = makeConversation('c1');
    const c2 = makeConversation('c2');
    useChatStore.setState({ conversations: [c1, c2], activeConversationId: 'c1', chatKey: 'c1' });
    useChatStore.getState().openArtifactPreview('a.csv');
    vi.mocked(chatService.deleteConversation).mockResolvedValue(c2);

    await useChatStore.getState().deleteConversation('c2');

    const state = useChatStore.getState();
    expect(state.selectedArtifactPath).toBe('a.csv');
    expect(state.showArtifactPreview).toBe(true);
  });
});
