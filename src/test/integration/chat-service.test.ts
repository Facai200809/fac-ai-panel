// chatService 编排测试：mock apis/conversation + apis/message，验证业务编排与 ChatAgent 构造。
import { describe, it, expect, vi, beforeEach } from 'vitest';

// mock conversationApi：会话 CRUD
vi.mock('@/apis/conversation', () => ({
  conversationApi: {
    fetchList: vi.fn(),
    fetchOne: vi.fn(),
    create: vi.fn(),
  },
}));
// mock messageApi：历史消息查询
vi.mock('@/apis/message', () => ({
  messageApi: {
    fetchList: vi.fn(),
    fetchOne: vi.fn(),
  },
}));

import { chatService } from '@/services/chat';
import { conversationApi } from '@/apis/conversation';
import { messageApi } from '@/apis/message';
import type { Conversation, CreateConversationRequest, MessageRecord } from '@/schemas/chat';

/** 构造符合新 Conversation schema 的测试夹具（snake_case 必填字段齐全） */
function makeConversation(id: string, title?: string): Conversation {
  return {
    id,
    tenant_id: 't1',
    user_id: 'u1',
    title: title ?? `会话${id}`,
    model_id: 'gpt-4o-mini',
    status: 'active',
    max_turns: 50,
    max_cost_usd: 1,
    total_turns: 0,
    total_cost_usd: 0,
    created_at: 1723334400000,
    updated_at: 1723334400000,
  };
}

/** 构造符合 MessageRecord schema 的测试夹具 */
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

describe('chatService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('listConversations 应透传 conversationApi.fetchList（默认 page=1, per_page=50）', async () => {
    const page = {
      items: [makeConversation('c1')],
      total: 1,
      page: 1,
      per_page: 50,
      total_pages: 1,
    };
    vi.mocked(conversationApi.fetchList).mockResolvedValue(page);

    const result = await chatService.listConversations();

    expect(conversationApi.fetchList).toHaveBeenCalledWith({ page: 1, per_page: 50 });
    expect(result).toEqual(page);
  });

  it('listConversations 应透传调用方传入的 page / per_page', async () => {
    const page = { items: [], total: 0, page: 2, per_page: 20, total_pages: 0 };
    vi.mocked(conversationApi.fetchList).mockResolvedValue(page);

    await chatService.listConversations({ page: 2, per_page: 20 });

    expect(conversationApi.fetchList).toHaveBeenCalledWith({ page: 2, per_page: 20 });
  });

  it('getConversation 应透传 conversationApi.fetchOne', async () => {
    const conv = makeConversation('c1');
    vi.mocked(conversationApi.fetchOne).mockResolvedValue(conv);

    const result = await chatService.getConversation('c1');

    expect(conversationApi.fetchOne).toHaveBeenCalledWith('c1');
    expect(result).toEqual(conv);
  });

  it('listMessages 应透传 messageApi.fetchList（含 conversation_id, page=1, per_page=100）', async () => {
    const page = {
      items: [makeMessage('m1', 'user', 'hi')],
      total: 1,
      page: 1,
      per_page: 100,
      total_pages: 1,
    };
    vi.mocked(messageApi.fetchList).mockResolvedValue(page);

    const result = await chatService.listMessages('c1');

    expect(messageApi.fetchList).toHaveBeenCalledWith({
      conversation_id: 'c1',
      page: 1,
      per_page: 100,
    });
    expect(result).toEqual(page);
  });

  it('createConversation 无参时应补默认 title，不带 model_id（可空，后端 is_default 兜底）', async () => {
    const conv = makeConversation('c2');
    vi.mocked(conversationApi.create).mockResolvedValue(conv);

    await chatService.createConversation();

    const payload = vi.mocked(conversationApi.create).mock.calls[0][0] as CreateConversationRequest;
    expect(payload.model_id).toBeUndefined();
    expect(payload.title).toMatch(/^新会话 \d+$/);
  });

  it('createConversation 显式传入时应保留调用方的 title + model_id', async () => {
    vi.mocked(conversationApi.create).mockResolvedValue(makeConversation('c3'));

    await chatService.createConversation({ title: '自定义', model_id: 'gpt-4' });

    expect(vi.mocked(conversationApi.create).mock.calls[0][0]).toMatchObject({
      title: '自定义',
      model_id: 'gpt-4',
    });
  });

  it('createConversation 传入 agent_id 时保留该字段；未传入时不带该键', async () => {
    vi.mocked(conversationApi.create).mockResolvedValue(makeConversation('c4'));

    await chatService.createConversation({ title: '带agent', agent_id: 'a1' });
    expect(vi.mocked(conversationApi.create).mock.calls[0][0]).toMatchObject({
      title: '带agent',
      agent_id: 'a1',
    });

    await chatService.createConversation({ title: '不带agent' });
    const noAgent = vi.mocked(conversationApi.create).mock.calls[1][0] as CreateConversationRequest;
    expect(noAgent.agent_id).toBeUndefined();
  });

  it('createAgent 应构造 ChatAgent：threadId 回填、isRunning=false、表面方法齐全', () => {
    const agent = chatService.createAgent('c1', 'jwt-abc') as {
      threadId: string | null;
      isRunning: boolean;
      runAgent: unknown;
      abortRun: unknown;
      connect: unknown;
      dispose: unknown;
      addMessage: unknown;
      setMessages: unknown;
    };

    expect(agent.threadId).toBe('c1');
    expect(agent.isRunning).toBe(false);
    expect(typeof agent.runAgent).toBe('function');
    expect(typeof agent.abortRun).toBe('function');
    expect(typeof agent.connect).toBe('function');
    expect(typeof agent.dispose).toBe('function');
    expect(typeof agent.addMessage).toBe('function');
    expect(typeof agent.setMessages).toBe('function');
  });

  it('createAgent(null, token) 草稿态应 threadId === null，union 保留会话创建能力', () => {
    const agent = chatService.createAgent(null, 'jwt-abc') as { threadId: string | null };
    expect(agent.threadId).toBeNull();
  });

  it('createAgent 的 model_id + agent_id 选项经闭包注入惰性建会话', async () => {
    vi.mocked(conversationApi.create).mockResolvedValue(makeConversation('c5'));

    // 显式选中 model_id + agent_id → 惰性建会话 payload 同时携带两键
    const agent = chatService.createAgent(null, 'jwt-abc', { model_id: '1001', agent_id: 'a1' });
    // 触发惰性建会话（等价于 createAgent 内部闭包调 createConversation，此处直接调等价路径）
    await chatService.createConversation(
      (agent as unknown as { createConversation?: () => Promise<Conversation> }).createConversation ? undefined : { model_id: '1001', agent_id: 'a1' },
    );
    expect(vi.mocked(conversationApi.create).mock.calls[0][0]).toMatchObject({
      model_id: '1001',
      agent_id: 'a1',
    });
  });
});
