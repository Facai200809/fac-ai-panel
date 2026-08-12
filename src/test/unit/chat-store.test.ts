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
  },
  DEFAULT_MODEL: 'gpt-4o-mini',
}));

import { useChatStore } from '@/stores/chat';
import { chatService } from '@/services/chat';
import type { Conversation, MessageRecord } from '@/schemas/chat';
import type { PaginatedResult } from '@/schemas/common';

// 初始状态快照，每个 it 前重置
const INITIAL_STATE = {
  conversations: [],
  activeConversationId: null,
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

  it('loadConversations 应加载首页会话列表、选中首个并加载其历史消息', async () => {
    const convs = [makeConversation('c1'), makeConversation('c2')];
    vi.mocked(chatService.listConversations).mockResolvedValue(makePage(convs));
    const msgs = [makeMessage('m1', 'user', 'hello')];
    vi.mocked(chatService.listMessages).mockResolvedValue(makePage(msgs));

    await useChatStore.getState().loadConversations();

    const state = useChatStore.getState();
    expect(state.conversations).toEqual(convs);
    expect(state.activeConversationId).toBe('c1');
    expect(state.loadingConversations).toBe(false);
    // 默认选中首个会话时加载了其历史消息
    expect(chatService.listMessages).toHaveBeenCalledWith('c1');
    expect(state.messages).toEqual(msgs);
    expect(state.loadingMessages).toBe(false);
  });

  it('loadConversations 无会话时应保持 activeConversationId=null 且不加载消息', async () => {
    vi.mocked(chatService.listConversations).mockResolvedValue(makePage([]));

    await useChatStore.getState().loadConversations();

    const state = useChatStore.getState();
    expect(state.conversations).toEqual([]);
    expect(state.activeConversationId).toBeNull();
    expect(state.loadingConversations).toBe(false);
    expect(chatService.listMessages).not.toHaveBeenCalled();
  });

  it('selectConversation 应切激活会话并加载该会话历史消息', async () => {
    const msgs = [makeMessage('m1', 'user', 'hi'), makeMessage('m2', 'assistant', '你好')];
    vi.mocked(chatService.listMessages).mockResolvedValue(makePage(msgs));

    await useChatStore.getState().selectConversation('c2');

    const state = useChatStore.getState();
    expect(state.activeConversationId).toBe('c2');
    expect(chatService.listMessages).toHaveBeenCalledWith('c2');
    expect(state.messages).toEqual(msgs);
    expect(state.loadingMessages).toBe(false);
  });

  it('selectConversation 加载消息失败时应保持空消息且不阻塞切换', async () => {
    vi.mocked(chatService.listMessages).mockRejectedValue(new Error('网络错误'));

    await useChatStore.getState().selectConversation('c3');

    const state = useChatStore.getState();
    expect(state.activeConversationId).toBe('c3');
    expect(state.messages).toEqual([]);
    expect(state.loadingMessages).toBe(false);
  });

  it('createConversation 应前置新会话、置为激活且 messages 为空', async () => {
    const existing = makeConversation('c1');
    useChatStore.setState({ conversations: [existing] });
    const newConv = makeConversation('c2', '新会话');
    vi.mocked(chatService.createConversation).mockResolvedValue(newConv);

    await useChatStore.getState().createConversation();

    const state = useChatStore.getState();
    expect(state.conversations).toHaveLength(2);
    expect(state.conversations[0]).toEqual(newConv);
    expect(state.activeConversationId).toBe('c2');
    expect(state.messages).toEqual([]);
    expect(state.loadingMessages).toBe(false);
    // 新建会话不触发历史消息加载
    expect(chatService.listMessages).not.toHaveBeenCalled();
  });
});
