// useChatStore 动作测试：mock chatService，验证会话列表加载 / 切换（含历史消息加载）/ 草稿态新建 / registerConversation / refreshMessages。
// 关键变化（ADR-006）：createConversation 降为本地草稿态（零后端调用）；新增 registerConversation（惰性创建回填）与 refreshMessages（终态刷新）。
import { describe, it, expect, vi, beforeEach } from 'vitest';

// mock chatService：所有方法用 vi.fn 占位，测试中按需配置返回值
vi.mock('@/services/chat', () => ({
  chatService: {
    listConversations: vi.fn(), // 返回 PaginatedResult<Conversation>
    getConversation: vi.fn(),
    listMessages: vi.fn(), // 返回 PaginatedResult<MessageRecord>
    createConversation: vi.fn(), // 返回 Conversation
    createAgent: vi.fn(),
  },
  DEFAULT_MODEL: 'gpt-4o-mini',
}));

import { useChatStore } from '@/stores/chat';
import { chatService } from '@/services/chat';
import type { Conversation, MessageRecord } from '@/schemas/chat';
import type { PaginatedResult } from '@/schemas/common';

// 初始状态快照，每个 it 前重置（含 chatKey）
const INITIAL_STATE = {
  conversations: [],
  activeConversationId: null,
  chatKey: null,
  loadingConversations: false,
  messages: [],
  loadingMessages: false,
};

/** 构造符合 Conversation schema（snake_case）的测试夹具 */
function makeConversation(id: string, title?: string): Conversation {
  return {
    id,
    tenant_id: 't1',
    user_id: 'u1',
    title: title ?? `会话 ${id}`,
    model: 'gpt-4o-mini',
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

  it('loadConversations 应加载首页会话列表、选中首个（chatKey 同步）并加载其历史消息', async () => {
    const convs = [makeConversation('c1'), makeConversation('c2')];
    vi.mocked(chatService.listConversations).mockResolvedValue(makePage(convs));
    const msgs = [makeMessage('m1', 'user', 'hello')];
    vi.mocked(chatService.listMessages).mockResolvedValue(makePage(msgs));

    await useChatStore.getState().loadConversations();

    const state = useChatStore.getState();
    expect(state.conversations).toEqual(convs);
    expect(state.activeConversationId).toBe('c1');
    expect(state.chatKey).toBe('c1'); // 对话区挂载 key 同步首个会话
    expect(state.loadingConversations).toBe(false);
    // 默认选中首个会话时加载了其历史消息
    expect(chatService.listMessages).toHaveBeenCalledWith('c1');
    expect(state.messages).toEqual(msgs);
    expect(state.loadingMessages).toBe(false);
  });

  it('loadConversations 无会话时应保持 activeConversationId/chatKey=null 且不加载消息', async () => {
    vi.mocked(chatService.listConversations).mockResolvedValue(makePage([]));

    await useChatStore.getState().loadConversations();

    const state = useChatStore.getState();
    expect(state.conversations).toEqual([]);
    expect(state.activeConversationId).toBeNull();
    expect(state.chatKey).toBeNull();
    expect(state.loadingConversations).toBe(false);
    expect(chatService.listMessages).not.toHaveBeenCalled();
  });

  it('selectConversation 应切激活会话 + chatKey 并加载该会话历史消息', async () => {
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

  it('createConversation 应为草稿态：零后端调用，activeConversationId/chatKey=null、messages 清空', () => {
    useChatStore.setState({ conversations: [makeConversation('c1')], chatKey: 'c1', activeConversationId: 'c1' });

    useChatStore.getState().createConversation();

    const state = useChatStore.getState();
    expect(state.activeConversationId).toBeNull();
    expect(state.chatKey).toBeNull();
    expect(state.messages).toEqual([]);
    expect(state.loadingMessages).toBe(false);
    // 草稿态不调后端（ADR-006 决策 1：点新建不打后端，避免空会话）
    expect(chatService.createConversation).not.toHaveBeenCalled();
    expect(chatService.listMessages).not.toHaveBeenCalled();
  });

  it('registerConversation 应前置新会话 + 高亮，chatKey 保持不变（对话区不重挂载）且不重置 messages 引用', () => {
    const existing = makeConversation('c1');
    const msgs = [makeMessage('m1', 'user', 'hi')];
    useChatStore.setState({
      conversations: [existing],
      activeConversationId: 'c1',
      chatKey: 'c1',
      messages: msgs,
    });
    const newConv = makeConversation('c2', '新会话');
    const messagesRefBefore = useChatStore.getState().messages;

    useChatStore.getState().registerConversation(newConv);

    const state = useChatStore.getState();
    expect(state.conversations).toHaveLength(2);
    expect(state.conversations[0]).toEqual(newConv); // 前置
    expect(state.activeConversationId).toBe('c2'); // 列表高亮新会话
    expect(state.chatKey).toBe('c1'); // 对话区保持挂载会话，不重挂载
    // ⚠️ 不重置 messages 引用：避免 syncedMessages 引用变化触发 hook「整体替换」清空首轮流式展示
    expect(state.messages).toBe(messagesRefBefore);
    expect(chatService.listMessages).not.toHaveBeenCalled();
  });

  it('refreshMessages 应拉取该会话历史并写入（不置 loadingMessages）', async () => {
    useChatStore.setState({ activeConversationId: 'c1', messages: [] });
    const msgs = [makeMessage('m1', 'user', 'hi')];
    vi.mocked(chatService.listMessages).mockResolvedValue(makePage(msgs));

    await useChatStore.getState().refreshMessages('c1');

    const state = useChatStore.getState();
    expect(chatService.listMessages).toHaveBeenCalledWith('c1');
    expect(state.messages).toEqual(msgs);
    expect(state.loadingMessages).toBe(false); // 终态刷新不置 loading（避免闪烁）
  });

  it('refreshMessages 防竞态：activeConversationId 已切换时丢弃拉取结果', async () => {
    useChatStore.setState({ activeConversationId: 'c1', messages: [] });
    const msgs = [makeMessage('m1', 'user', 'hi')];
    vi.mocked(chatService.listMessages).mockResolvedValue(makePage(msgs));

    // 拉取期间用户切到 c2（模拟竞态）
    const promise = useChatStore.getState().refreshMessages('c1');
    useChatStore.setState({ activeConversationId: 'c2' });
    await promise;

    const state = useChatStore.getState();
    expect(state.messages).toEqual([]); // 结果被丢弃（防竞态守卫）
  });

  it('refreshMessages 失败应保持现状不阻塞', async () => {
    useChatStore.setState({ activeConversationId: 'c1', messages: [] });
    vi.mocked(chatService.listMessages).mockRejectedValue(new Error('网络错误'));

    await useChatStore.getState().refreshMessages('c1');

    const state = useChatStore.getState();
    expect(state.messages).toEqual([]);
    expect(state.loadingMessages).toBe(false);
  });
});
