// chatService 编排测试：mock apis/chat + apis/conversation + @ag-ui/client，
// 验证业务编排与 HttpAgent 构造（含 token 鉴权头注入）。
import { describe, it, expect, vi, beforeEach } from 'vitest';

// mock HttpAgent 构造函数，便于断言传入参数（url / threadId / headers）
vi.mock('@ag-ui/client', () => ({
  HttpAgent: vi.fn(),
}));
// mock chatApi：仅流式 URL 构造器
vi.mock('@/apis/chat', () => ({
  chatApi: {
    chatStreamUrl: vi.fn(),
  },
}));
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

import { HttpAgent } from '@ag-ui/client';
import { chatService } from '@/services/chat';
import { chatApi } from '@/apis/chat';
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
    model: 'gpt-4o-mini',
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

  it('createConversation 无参时应补默认 title + model', async () => {
    const conv = makeConversation('c2');
    vi.mocked(conversationApi.create).mockResolvedValue(conv);

    await chatService.createConversation();

    const payload = vi.mocked(conversationApi.create).mock.calls[0][0] as CreateConversationRequest;
    expect(payload.model).toBe('gpt-4o-mini');
    expect(payload.title).toMatch(/^新会话 \d+$/);
  });

  it('createConversation 显式传入时应保留调用方的 title + model', async () => {
    vi.mocked(conversationApi.create).mockResolvedValue(makeConversation('c3'));

    await chatService.createConversation({ title: '自定义', model: 'gpt-4' });

    expect(vi.mocked(conversationApi.create).mock.calls[0][0]).toMatchObject({
      title: '自定义',
      model: 'gpt-4',
    });
  });

  it('createAgent 应构造 HttpAgent，传入 chatStreamUrl、threadId=id、headers 含 Bearer token', () => {
    vi.mocked(chatApi.chatStreamUrl).mockReturnValue('http://localhost:8080/chat');

    chatService.createAgent('c1', 'jwt-abc');

    expect(chatApi.chatStreamUrl).toHaveBeenCalledOnce();
    expect(HttpAgent).toHaveBeenCalledOnce();
    const arg = vi.mocked(HttpAgent).mock.calls[0][0] as {
      url: string;
      threadId: string;
      headers: Record<string, string>;
    };
    expect(arg.url).toBe('http://localhost:8080/chat');
    expect(arg.threadId).toBe('c1');
    // ADR-004 §7 核心断言：HttpAgent 不走 axios，鉴权头显式注入
    expect(arg.headers).toEqual({ Authorization: 'Bearer jwt-abc' });
  });
});
