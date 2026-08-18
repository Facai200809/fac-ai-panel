// chatService 编排测试：mock apis/conversation + apis/message，
// 验证业务编排与 ChatAgent 构造（threadId 可空 = 草稿态；@ag-ui/client 已移除，ADR-006）。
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
import { ChatAgent } from '@/services/chat-agent';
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

  it('createAgent 应返回 ChatAgent 实例，threadId 透传会话 ID', () => {
    const agent = chatService.createAgent('c1', 'jwt-abc');

    expect(agent).toBeInstanceOf(ChatAgent);
    expect(agent.threadId).toBe('c1');
    expect(agent.isRunning).toBe(false);
    // 两段式传输表面：POST run / GET 通道 / 协作式停止 / 生命周期 / 消息注入
    expect(typeof agent.runAgent).toBe('function');
    expect(typeof agent.abortRun).toBe('function');
    expect(typeof agent.connect).toBe('function');
    expect(typeof agent.dispose).toBe('function');
    expect(typeof agent.setSubscriber).toBe('function');
    expect(typeof agent.addMessage).toBe('function');
    expect(typeof agent.setMessages).toBe('function');
  });

  it('createAgent(null, token) 草稿态：threadId 为 null（首条消息时 agent 惰性建会话）', () => {
    const agent = chatService.createAgent(null, 'jwt-abc');

    expect(agent).toBeInstanceOf(ChatAgent);
    expect(agent.threadId).toBeNull();
  });

  it('createAgent 应注入 onConversationCreated 回调（惰性建会话成功后挂列表）', async () => {
    const conv = makeConversation('c9');
    vi.mocked(conversationApi.create).mockResolvedValue(conv);
    const onConversationCreated = vi.fn();

    const agent = chatService.createAgent(null, 'jwt-abc', { onConversationCreated });
    // 草稿态首条消息：agent 内部经注入的 createConversation 惰性建会话 → 回调触发。
    // mock fetch：GET /chat/stream 返回订阅就绪 RAW 事件（立即 resolve ready），POST /chat 返回受理 JSON。
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockImplementation(async (url: string | URL | Request) => {
      const raw = String(url);
      if (raw.includes('/chat/stream')) {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('data: {"type":"RAW"}\n\n'));
            controller.close();
          },
        });
        return { ok: true, body: stream } as unknown as Response;
      }
      return {
        ok: true,
        json: async () => ({ conversationId: 'c9', jobId: 'j1', status: 'accepted', jobType: 'run' }),
      } as unknown as Response;
    }) as unknown as typeof fetch;
    try {
      await agent.runAgent({}, {});
    } finally {
      globalThis.fetch = originalFetch;
    }

    expect(conversationApi.create).toHaveBeenCalled();
    expect(onConversationCreated).toHaveBeenCalledWith(conv);
  });
});
