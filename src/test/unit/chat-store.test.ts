// useChatStore 动作测试：mock chatService，验证会话/消息加载与切换逻辑。
import { describe, it, expect, vi, beforeEach } from 'vitest';

// mock chatService：所有方法用 vi.fn 占位，测试中按需配置返回值
vi.mock('@/services/chat', () => ({
  chatService: {
    listConversations: vi.fn(),
    getMessages: vi.fn(),
    createConversation: vi.fn(),
    removeConversation: vi.fn(),
    stopGeneration: vi.fn(),
    createAgent: vi.fn(),
  },
}));

import { useChatStore } from '@/stores/chat';
import { chatService } from '@/services/chat';
import type { Conversation, ChatMessage } from '@/schemas/chat';

// 初始状态快照，每个 it 前重置
const INITIAL_STATE = {
  conversations: [],
  activeConversationId: null,
  messages: [],
  loadingConversations: false,
  loadingMessages: false,
};

function makeConversation(id: string, title?: string): Conversation {
  return {
    id,
    title: title ?? `会话 ${id}`,
    createdAt: '2026-08-11T00:00:00.000Z',
    updatedAt: '2026-08-11T00:00:00.000Z',
    messageCount: 0,
  };
}

function makeMessage(id: string): ChatMessage {
  return {
    id,
    role: 'user',
    content: `消息 ${id}`,
    status: 'completed',
    createdAt: '2026-08-11T00:00:00.000Z',
  };
}

describe('useChatStore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useChatStore.setState(INITIAL_STATE);
  });

  it('loadConversations 应加载会话列表并默认选中首个 + 加载其消息', async () => {
    const convs = [makeConversation('c1'), makeConversation('c2')];
    const msgs = [makeMessage('m1')];
    vi.mocked(chatService.listConversations).mockResolvedValue(convs);
    vi.mocked(chatService.getMessages).mockResolvedValue(msgs);

    await useChatStore.getState().loadConversations();

    const state = useChatStore.getState();
    expect(state.conversations).toEqual(convs);
    expect(state.activeConversationId).toBe('c1');
    expect(state.messages).toEqual(msgs);
    expect(state.loadingConversations).toBe(false);
    expect(state.loadingMessages).toBe(false);
  });

  it('loadConversations 无会话时应保持 activeConversationId=null', async () => {
    vi.mocked(chatService.listConversations).mockResolvedValue([]);

    await useChatStore.getState().loadConversations();

    const state = useChatStore.getState();
    expect(state.conversations).toEqual([]);
    expect(state.activeConversationId).toBeNull();
    expect(state.loadingConversations).toBe(false);
  });

  it('selectConversation 应清旧消息、置 loading、加载新消息并复位 loading', async () => {
    // 预置一条旧消息
    useChatStore.setState({ messages: [makeMessage('old')] });
    const msgs = [makeMessage('new1'), makeMessage('new2')];
    vi.mocked(chatService.getMessages).mockResolvedValue(msgs);

    await useChatStore.getState().selectConversation('c2');

    const state = useChatStore.getState();
    expect(state.activeConversationId).toBe('c2');
    expect(state.messages).toEqual(msgs);
    expect(state.loadingMessages).toBe(false);
  });

  it('selectConversation 应有切换竞态保护（旧请求不覆盖新会话）', async () => {
    // 模拟：selectConversation(c1) 的请求未返回前，activeConversationId 被切到 c2
    const msgsC1 = [makeMessage('from-c1')];
    vi.mocked(chatService.getMessages).mockImplementation(async (id) => {
      if (id === 'c1') {
        // 在 c1 的 resolve 前切换到 c2
        useChatStore.setState({ activeConversationId: 'c2' });
        return msgsC1;
      }
      return [];
    });

    await useChatStore.getState().selectConversation('c1');

    // c1 的结果不应写入（已被 c2 覆盖激活态）
    expect(useChatStore.getState().messages).toEqual([]);
  });

  it('createConversation 应前置新会话并置为激活、清空 messages', async () => {
    const existing = makeConversation('c1');
    useChatStore.setState({ conversations: [existing], messages: [makeMessage('m1')] });
    const newConv = makeConversation('c2', '新会话');
    vi.mocked(chatService.createConversation).mockResolvedValue(newConv);

    await useChatStore.getState().createConversation();

    const state = useChatStore.getState();
    expect(state.conversations).toHaveLength(2);
    expect(state.conversations[0]).toEqual(newConv);
    expect(state.activeConversationId).toBe('c2');
    expect(state.messages).toEqual([]);
  });

  it('removeConversation 删除非激活项不影响激活态', async () => {
    const c1 = makeConversation('c1');
    const c2 = makeConversation('c2');
    useChatStore.setState({ conversations: [c1, c2], activeConversationId: 'c1' });
    vi.mocked(chatService.removeConversation).mockResolvedValue(undefined);

    await useChatStore.getState().removeConversation('c2');

    const state = useChatStore.getState();
    expect(state.conversations).toEqual([c1]);
    expect(state.activeConversationId).toBe('c1');
  });

  it('removeConversation 删除激活项应重选首个', async () => {
    const c1 = makeConversation('c1');
    const c2 = makeConversation('c2');
    useChatStore.setState({ conversations: [c1, c2], activeConversationId: 'c1', messages: [makeMessage('m1')] });
    vi.mocked(chatService.removeConversation).mockResolvedValue(undefined);
    vi.mocked(chatService.getMessages).mockResolvedValue([makeMessage('m2')]);

    await useChatStore.getState().removeConversation('c1');

    const state = useChatStore.getState();
    expect(state.conversations).toEqual([c2]);
    expect(state.activeConversationId).toBe('c2');
  });

  it('removeConversation 删除最后一个会话应进入空态', async () => {
    const c1 = makeConversation('c1');
    useChatStore.setState({ conversations: [c1], activeConversationId: 'c1' });
    vi.mocked(chatService.removeConversation).mockResolvedValue(undefined);

    await useChatStore.getState().removeConversation('c1');

    const state = useChatStore.getState();
    expect(state.conversations).toEqual([]);
    expect(state.activeConversationId).toBeNull();
    expect(state.messages).toEqual([]);
  });
});
