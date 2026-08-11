// chatService 编排测试：mock @/apis/chat，验证业务编排与 HttpAgent 构造。
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { HttpAgent } from '@ag-ui/client';

// mock chatApi：所有方法用 vi.fn 占位
vi.mock('@/apis/chat', () => ({
  chatApi: {
    fetchConversationList: vi.fn(),
    fetchMessages: vi.fn(),
    createConversation: vi.fn(),
    deleteConversation: vi.fn(),
    stopGenerate: vi.fn(),
    messagesStreamUrl: vi.fn(),
  },
}));

import { chatService } from '@/services/chat';
import { chatApi } from '@/apis/chat';
import type { Conversation, CreateConversationResponse } from '@/schemas/chat';

describe('chatService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('listConversations 应透传 chatApi.fetchConversationList', async () => {
    const convs: Conversation[] = [
      { id: 'c1', title: '会话1', createdAt: '2026-08-11T00:00:00.000Z', updatedAt: '2026-08-11T00:00:00.000Z', messageCount: 3 },
    ];
    vi.mocked(chatApi.fetchConversationList).mockResolvedValue(convs);

    const result = await chatService.listConversations();

    expect(chatApi.fetchConversationList).toHaveBeenCalledOnce();
    expect(result).toEqual(convs);
  });

  it('getMessages 应透传 chatApi.fetchMessages', async () => {
    vi.mocked(chatApi.fetchMessages).mockResolvedValue([]);

    await chatService.getMessages('c1');

    expect(chatApi.fetchMessages).toHaveBeenCalledWith('c1');
  });

  it('createConversation 应把 CreateConversationResponse 补 messageCount:0 转为 Conversation', async () => {
    const res: CreateConversationResponse = {
      id: 'c2',
      title: '新会话',
      createdAt: '2026-08-11T00:00:00.000Z',
      updatedAt: '2026-08-11T00:00:00.000Z',
    };
    vi.mocked(chatApi.createConversation).mockResolvedValue(res);

    const result = await chatService.createConversation();

    expect(chatApi.createConversation).toHaveBeenCalledWith({});
    expect(result).toEqual({
      id: 'c2',
      title: '新会话',
      createdAt: '2026-08-11T00:00:00.000Z',
      updatedAt: '2026-08-11T00:00:00.000Z',
      messageCount: 0,
    });
  });

  it('createConversation 带 title 时应传入 { title }', async () => {
    const res: CreateConversationResponse = {
      id: 'c3',
      title: '自定义',
      createdAt: '2026-08-11T00:00:00.000Z',
      updatedAt: '2026-08-11T00:00:00.000Z',
    };
    vi.mocked(chatApi.createConversation).mockResolvedValue(res);

    await chatService.createConversation('自定义');

    expect(chatApi.createConversation).toHaveBeenCalledWith({ title: '自定义' });
  });

  it('removeConversation 应透传 chatApi.deleteConversation', async () => {
    vi.mocked(chatApi.deleteConversation).mockResolvedValue(undefined);

    await chatService.removeConversation('c1');

    expect(chatApi.deleteConversation).toHaveBeenCalledWith('c1');
  });

  it('stopGeneration 应透传 chatApi.stopGenerate', async () => {
    vi.mocked(chatApi.stopGenerate).mockResolvedValue(undefined);

    await chatService.stopGeneration('c1');

    expect(chatApi.stopGenerate).toHaveBeenCalledWith('c1');
  });

  it('createAgent 应返回 HttpAgent，url 含正确会话端点，threadId 为会话 ID', () => {
    vi.mocked(chatApi.messagesStreamUrl).mockReturnValue('/api/chat/conversations/c1/messages');

    const agent = chatService.createAgent('c1');

    expect(chatApi.messagesStreamUrl).toHaveBeenCalledWith('c1');
    expect(agent).toBeInstanceOf(HttpAgent);
    // instanceof 收窄到 HttpAgent 后访问子类特有属性 url
    expect(agent instanceof HttpAgent && agent.url).toBe('/api/chat/conversations/c1/messages');
    // threadId 在 AbstractAgent 基类上，可直接访问
    expect(agent.threadId).toBe('c1');
  });
});
