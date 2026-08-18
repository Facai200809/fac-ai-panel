// use-ag-ui-chat.test.ts
// hook 状态机测试：验证 ag-ui 事件 → chats 状态、防御式增量模型（孤儿 delta 静默丢弃）、
// 受控/半受控、发送/停止/防重入、attach 实时回显（setSubscriber 被动订阅）、终态刷新（onRunFinished/syncedMessages）。
// 用 @testing-library/react 的 renderHook 渲染，手动调用 subscriber 回调模拟事件流。
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { ChatAgentSurface } from '@/schemas/agent';

import { useAgUiChat } from '@/components/f-ai-chat/use-ag-ui-chat';
import type { SemiMessage } from '@/components/f-ai-chat/ag-ui-adapter';

/** mock agent 工厂（ChatAgentSurface，两段式表面：connect/dispose/setSubscriber + runAgent/abortRun） */
function createMockAgent(): ChatAgentSurface {
  return {
    threadId: 'test-thread',
    messages: [],
    isRunning: false,
    runAgent: vi.fn().mockResolvedValue({
      conversationId: 'c1',
      jobId: 'j1',
      status: 'accepted',
      jobType: 'run',
    }),
    abortRun: vi.fn().mockResolvedValue({ status: 'accepted', message: '已停止' }),
    connect: vi.fn(),
    setSubscriber: vi.fn(),
    dispose: vi.fn(),
    addMessage: vi.fn(),
    setMessages: vi.fn(),
  } as unknown as ChatAgentSurface;
}

/**
 * 测试用最小化 subscriber 接口：只声明 hook 实际读取的回调字段（新 payload 形状，见 schemas/agent）。
 * 用具体窄接口断言收窄（非 as any / as unknown），便于以最小 payload 模拟事件。
 */
interface TestSubscriber {
  onRunStartedEvent?(p: { runId: string }): unknown;
  onRunFinishedEvent?(p: { runId: string; outcome: { type: 'success' } | { type: 'interrupt'; interrupts?: unknown[] } }): unknown;
  onRunErrorEvent?(p: { runId?: string; message?: string }): unknown;
  onTextMessageStartedEvent?(p: { messageId: string }): unknown;
  onTextMessageContentEvent?(p: { messageId: string; delta: string }): unknown;
  onTextMessageEndEvent?(p: { messageId: string; textMessageBuffer?: string }): unknown;
  onReasoningMessageStartedEvent?(p: { messageId: string }): unknown;
  onReasoningMessageContentEvent?(p: { messageId: string; delta: string }): unknown;
  onReasoningMessageEndEvent?(p: { messageId: string; reasoningMessageBuffer?: string }): unknown;
  onToolCallEndEvent?(p: { toolCallId: string; toolCallName: string; toolCallArgs: Record<string, unknown> }): unknown;
  onToolCallResultEvent?(p: { toolCallId: string; content: string }): unknown;
  onStepStartedEvent?(p: { stepName: string }): unknown;
  onStepFinishedEvent?(p: { stepName: string }): unknown;
}

// 从 mockAgent.runAgent 调用中提取最近一次的 subscriber（断言到窄接口）
function getCapturedSubscriber(agent: ChatAgentSurface): TestSubscriber {
  const calls = vi.mocked(agent.runAgent).mock.calls;
  const last = calls.at(-1);
  if (!last) throw new Error('runAgent 未被调用');
  // subscriber 是 runAgent 第二参数
  return last[1] as TestSubscriber;
}

// 从 mockAgent.setSubscriber 调用中提取被动订阅的 subscriber（attach 实时回显用）
function getAttachedSubscriber(agent: ChatAgentSurface): TestSubscriber {
  const calls = vi.mocked(agent.setSubscriber).mock.calls;
  const last = calls.at(-1);
  if (!last) throw new Error('setSubscriber 未被调用');
  return last[0] as unknown as TestSubscriber;
}

// 跑一遍「sendMessage + RUN_STARTED + 文本 STARTED + delta 流」的公共前置，返回 subscriber
async function startRun(agent: ChatAgentSurface) {
  const { result } = renderHook(() => useAgUiChat({ agent }));
  await act(async () => {
    await result.current.sendMessage('hi');
  });
  const subscriber = getCapturedSubscriber(agent);
  act(() => subscriber.onRunStartedEvent?.({ runId: 'run-1' }));
  act(() => subscriber.onTextMessageStartedEvent?.({ messageId: 'm-1' }));
  return { result, subscriber };
}

describe('useAgUiChat', () => {
  let agent: ChatAgentSurface;

  beforeEach(() => {
    agent = createMockAgent();
  });

  it('半受控模式：chats 初始等于 initialMessages', () => {
    const initial: SemiMessage[] = [{ id: 'm1', role: 'user', content: 'hi' }];
    const { result } = renderHook(() => useAgUiChat({ agent, initialMessages: initial }));
    expect(result.current.chats).toEqual(initial);
    expect(result.current.generating).toBe(false);
    expect(result.current.runState).toBe('idle');
  });

  it('挂载应 connect + setSubscriber 注册被动订阅（attach 实时回显），卸载应 dispose', () => {
    const { unmount } = renderHook(() => useAgUiChat({ agent }));
    expect(agent.connect).toHaveBeenCalledTimes(1);
    expect(agent.setSubscriber).toHaveBeenCalledTimes(1);
    expect(typeof getAttachedSubscriber(agent).onTextMessageStartedEvent).toBe('function');
    unmount();
    expect(agent.dispose).toHaveBeenCalledTimes(1);
  });

  it('sendMessage 应追加 role=user 的用户消息（占位消息紧随其后）并触发 runAgent', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const chats = result.current.chats as SemiMessage[];
    const userMsg = chats.find((m) => m.role === 'user');
    expect(userMsg).toBeDefined();
    expect(userMsg!.content).toBe('hi');
    // 占位消息紧随用户消息之后（loading 气泡）
    expect(chats[chats.length - 1].role).toBe('assistant');
    expect(agent.runAgent).toHaveBeenCalledTimes(1);
  });

  it('sendMessage 应乐观置 generating=true + runState=running（不等 RUN_STARTED）', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    // runAgent 尚未派发 RUN_STARTED，状态也应立即进入 generating（驱动输入框清空 + loading）
    expect(result.current.generating).toBe(true);
    expect(result.current.runState).toBe('running');
  });

  it('sendMessage 应立即插入 in_progress 助手占位消息（不等 RUN_STARTED）', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const chats = result.current.chats as SemiMessage[];
    const last = chats[chats.length - 1];
    expect(last.role).toBe('assistant');
    expect(last.status).toBe('in_progress');
  });

  it('RUN_STARTED 检测到已有占位后不重复插入', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const before = (result.current.chats as SemiMessage[]).length;
    const subscriber = getCapturedSubscriber(agent);
    act(() => {
      subscriber.onRunStartedEvent?.({ runId: 'run-1' });
    });
    expect(result.current.generating).toBe(true);
    expect(result.current.runState).toBe('running');
    expect((result.current.chats as SemiMessage[]).length).toBe(before);
  });

  // ── 防御式增量模型（ADR-006 补充决策：孤儿 delta/end 静默丢弃）──

  it('正常流：STARTED 建内容项 → CONTENT 按 messageId 累计 delta → END 收尾', async () => {
    const { result, subscriber } = await startRun(agent);
    act(() => subscriber.onTextMessageContentEvent?.({ messageId: 'm-1', delta: '你' }));
    act(() => subscriber.onTextMessageContentEvent?.({ messageId: 'm-1', delta: '好' }));
    act(() => subscriber.onTextMessageEndEvent?.({ messageId: 'm-1' }));
    const chats = result.current.chats as SemiMessage[];
    const last = chats[chats.length - 1];
    const content = last.content as { type: string; id?: string; content: { type: string; text: string }[] }[];
    const text = content.find((c) => c.type === 'message');
    expect(text!.id).toBe('m-1'); // 内容项携带 messageId
    expect(text!.content[0].text).toBe('你好');
  });

  it('孤儿 delta（未收到 STARTED）应静默丢弃：chats 不变', async () => {
    const { result, subscriber } = await startRun(agent);
    const before = JSON.stringify(result.current.chats);
    // 直接 CONTENT（无对应 STARTED）→ 静默丢弃，不更新不报错
    act(() => subscriber.onTextMessageContentEvent?.({ messageId: 'm-orphan', delta: '孤儿' }));
    expect(JSON.stringify(result.current.chats)).toBe(before);
  });

  it('孤儿 END（未收到 STARTED）应静默丢弃：chats 不变', async () => {
    const { result, subscriber } = await startRun(agent);
    const before = JSON.stringify(result.current.chats);
    act(() => subscriber.onTextMessageEndEvent?.({ messageId: 'm-orphan' }));
    expect(JSON.stringify(result.current.chats)).toBe(before);
  });

  it('re-STARTED 幂等：同一 messageId 重复 STARTED 不重复建内容项', async () => {
    const { result, subscriber } = await startRun(agent);
    act(() => subscriber.onTextMessageStartedEvent?.({ messageId: 'm-1' })); // 重复 STARTED
    const chats = result.current.chats as SemiMessage[];
    const last = chats[chats.length - 1];
    const content = last.content as { type: string; id?: string }[];
    expect(content.filter((c) => c.id === 'm-1')).toHaveLength(1);
  });

  it('END 携带 textMessageBuffer 时以 buffer 兜底替换（断线丢失 delta 的补救）', async () => {
    const { result, subscriber } = await startRun(agent);
    // 断线窗口内丢了一段 delta，但 END 携带完整 buffer → 兜底补齐
    act(() => subscriber.onTextMessageContentEvent?.({ messageId: 'm-1', delta: '前半' }));
    act(() => subscriber.onTextMessageEndEvent?.({ messageId: 'm-1', textMessageBuffer: '前半后半' }));
    const chats = result.current.chats as SemiMessage[];
    const last = chats[chats.length - 1];
    const content = last.content as { type: string; content: { type: string; text: string }[] }[];
    const text = content.find((c) => c.type === 'message');
    expect(text!.content[0].text).toBe('前半后半');
  });

  it('思考流：REASONING STARTED → CONTENT 累计 → END 收尾（同文本同构）', async () => {
    const { result, subscriber } = await startRun(agent);
    act(() => subscriber.onReasoningMessageStartedEvent?.({ messageId: 'r-1' }));
    act(() => subscriber.onReasoningMessageContentEvent?.({ messageId: 'r-1', delta: '思考' }));
    act(() => subscriber.onReasoningMessageContentEvent?.({ messageId: 'r-1', delta: '中' }));
    act(() => subscriber.onReasoningMessageEndEvent?.({ messageId: 'r-1' }));
    const chats = result.current.chats as SemiMessage[];
    const last = chats[chats.length - 1];
    const content = last.content as { type: string; id?: string; content: { type: string; text: string }[] }[];
    const reasoning = content.find((c) => c.type === 'reasoning');
    expect(reasoning!.id).toBe('r-1');
    expect(reasoning!.content[0].text).toBe('思考中');
  });

  it('孤儿思考 delta 应静默丢弃', async () => {
    const { result, subscriber } = await startRun(agent);
    const before = JSON.stringify(result.current.chats);
    act(() => subscriber.onReasoningMessageContentEvent?.({ messageId: 'r-orphan', delta: 'x' }));
    expect(JSON.stringify(result.current.chats)).toBe(before);
  });

  it('TOOL_CALL_END 应追加工具调用（完整 name/args 由 agent 层累积补全）', async () => {
    const { result, subscriber } = await startRun(agent);
    act(() =>
      subscriber.onToolCallEndEvent?.({
        toolCallId: 'tc1',
        toolCallName: 'search',
        toolCallArgs: { q: 'a' },
      }),
    );
    act(() =>
      subscriber.onToolCallResultEvent?.({
        toolCallId: 'tc1',
        content: '{"ok":true}',
      }),
    );
    const chats = result.current.chats as SemiMessage[];
    const last = chats[chats.length - 1];
    const content = last.content as { type: string; children?: Array<{ id: string; result?: string }> }[];
    const group = content.find((c) => c.type === 'tool_call_group');
    expect(group).toBeDefined();
    const tc = group!.children!.find((c) => c.id === 'tc1');
    expect(tc).toBeDefined();
    expect(tc!.result).toBe('{"ok":true}');
  });

  it('孤儿 TOOL_CALL_END（无活跃回合）应丢弃', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    // 未 sendMessage（无占位消息）→ onToolCallEndEvent 丢弃
    const subscriber = getAttachedSubscriber(agent);
    act(() =>
      subscriber.onToolCallEndEvent?.({
        toolCallId: 'tc-orphan',
        toolCallName: 'search',
        toolCallArgs: {},
      }),
    );
    expect(result.current.chats).toEqual([]);
  });

  it('同 toolCallId 重复 TOOL_CALL_END 不重复追加（去重）', async () => {
    const { result, subscriber } = await startRun(agent);
    act(() => subscriber.onToolCallEndEvent?.({ toolCallId: 'tc1', toolCallName: 'search', toolCallArgs: { q: 'a' } }));
    act(() => subscriber.onToolCallEndEvent?.({ toolCallId: 'tc1', toolCallName: 'search', toolCallArgs: { q: 'a' } }));
    const chats = result.current.chats as SemiMessage[];
    const last = chats[chats.length - 1];
    const content = last.content as { type: string; children?: unknown[] }[];
    const group = content.find((c) => c.type === 'tool_call_group');
    expect(group!.children).toHaveLength(1);
  });

  // ── runId 守卫（以事件内 runId 为准）──

  it('runId 守卫：RUN_FINISHED 的 runId ≠ 活跃 run 时不复位 generating/runState', async () => {
    const { result, subscriber } = await startRun(agent);
    // 上一个 run 的迟到收尾（runId 不匹配）
    act(() => subscriber.onRunFinishedEvent?.({ runId: 'run-OLD', outcome: { type: 'success' } }));
    expect(result.current.generating).toBe(true); // 未被错误复位
    expect(result.current.runState).toBe('running');
    // 当前 run 的收尾正常处理
    act(() => subscriber.onRunFinishedEvent?.({ runId: 'run-1', outcome: { type: 'success' } }));
    expect(result.current.generating).toBe(false);
    expect(result.current.runState).toBe('idle');
  });

  // ── 终态流转 ──

  it('RUN_FINISHED(success) 后 generating=false、占位消息 completed', async () => {
    const { result, subscriber } = await startRun(agent);
    act(() => subscriber.onRunFinishedEvent?.({ runId: 'run-1', outcome: { type: 'success' } }));
    expect(result.current.generating).toBe(false);
    expect(result.current.runState).toBe('idle');
    const chats = result.current.chats as SemiMessage[];
    expect(chats[chats.length - 1].status).toBe('completed');
  });

  it('RUN_FINISHED(success) 应触发 onRunFinished（终态刷新信号）', async () => {
    const onRunFinished = vi.fn();
    const { result } = renderHook(() => useAgUiChat({ agent, onRunFinished }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'run-1' }));
    act(() => subscriber.onRunFinishedEvent?.({ runId: 'run-1', outcome: { type: 'success' } }));
    expect(onRunFinished).toHaveBeenCalledTimes(1);
    expect(result.current.runState).toBe('idle');
  });

  it('RUN_FINISHED{interrupt} 应进入 waiting 态、追加 AskUserMessage 且不触发 onRunFinished', async () => {
    const onRunFinished = vi.fn();
    const { result } = renderHook(() => useAgUiChat({ agent, onRunFinished }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'run-1' }));
    act(() =>
      subscriber.onRunFinishedEvent?.({
        runId: 'run-1',
        outcome: {
          type: 'interrupt',
          interrupts: [
            { id: 'int_001', reason: 'input_required', metadata: { question: '你叫什么？', type: 'text' } },
          ],
        },
      }),
    );
    expect(result.current.generating).toBe(false);
    expect(result.current.runState).toBe('waiting');
    // waiting 是暂停不是结束，不触发终态刷新（补充决策 4）
    expect(onRunFinished).not.toHaveBeenCalled();
    const chats = result.current.chats as SemiMessage[];
    const last = chats[chats.length - 1];
    const content = last.content as { type: string; id?: string }[];
    expect(content.some((c) => c.type === 'ask_user' && c.id === 'int_001')).toBe(true);
  });

  it('RUN_ERROR 应触发 onError、占位消息置 failed、runState=error 且触发 onRunFinished', async () => {
    const onError = vi.fn();
    const onRunFinished = vi.fn();
    const { result } = renderHook(() => useAgUiChat({ agent, onError, onRunFinished }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'run-1' }));
    act(() => subscriber.onRunErrorEvent?.({ runId: 'run-1', message: 'boom' }));
    expect(onError).toHaveBeenCalledTimes(1);
    expect(result.current.runState).toBe('error');
    expect(onRunFinished).toHaveBeenCalledTimes(1); // error 也是终态 → 拉历史刷新
    const chats = result.current.chats as SemiMessage[];
    expect(chats[chats.length - 1].status).toBe('failed');
  });

  it('RUN_ERROR 无 runId（协议 passthrough 缺失）时应放行处理', async () => {
    const onError = vi.fn();
    const { result } = renderHook(() => useAgUiChat({ agent, onError }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'run-1' }));
    act(() => subscriber.onRunErrorEvent?.({ message: 'no runId' })); // runId 缺失 → 守卫短路放行
    expect(onError).toHaveBeenCalledTimes(1);
    expect(result.current.runState).toBe('error');
  });

  // ── POST 受理失败 ──

  it('POST 受理失败：runAgent reject → onError + 占位消息置 failed + generating=false', async () => {
    vi.mocked(agent.runAgent).mockRejectedValue(new Error('422 running'));
    const onError = vi.fn();
    const { result } = renderHook(() => useAgUiChat({ agent, onError }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    expect(onError).toHaveBeenCalledTimes(1);
    expect(result.current.generating).toBe(false);
    expect(result.current.runState).toBe('error');
    const chats = result.current.chats as SemiMessage[];
    expect(chats[chats.length - 1].status).toBe('failed'); // 占位消息不再残留 in_progress
  });

  // ── attach 实时回显（用户决策 2026-08-18）──

  it('attach 实时回显：仅挂载（未 sendMessage）时注入事件 → 防御模型建消息并展示', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    const subscriber = getAttachedSubscriber(agent);
    // 进行中 run 的后续事件（RUN_STARTED 可能已丢，直接 TEXT_MESSAGE_STARTED 兜底建消息）
    act(() => subscriber.onTextMessageStartedEvent?.({ messageId: 'm-attach' }));
    act(() => subscriber.onTextMessageContentEvent?.({ messageId: 'm-attach', delta: '续' }));
    act(() => subscriber.onTextMessageContentEvent?.({ messageId: 'm-attach', delta: '接' }));
    const chats = result.current.chats as SemiMessage[];
    const last = chats[chats.length - 1];
    expect(last.role).toBe('assistant');
    const content = last.content as { type: string; content: { type: string; text: string }[] }[];
    const text = content.find((c) => c.type === 'message');
    expect(text!.content[0].text).toBe('续接');
  });

  it('attach 实时回显：孤儿 CONTENT（无 START）静默丢弃', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    const subscriber = getAttachedSubscriber(agent);
    act(() => subscriber.onTextMessageContentEvent?.({ messageId: 'm-orphan-attach', delta: 'x' }));
    expect(result.current.chats).toEqual([]);
  });

  it('attach 实时回显：RUN_FINISHED(success) 触发 onRunFinished（拉历史收敛）', async () => {
    const onRunFinished = vi.fn();
    const { result } = renderHook(() => useAgUiChat({ agent, onRunFinished }));
    const subscriber = getAttachedSubscriber(agent);
    act(() => subscriber.onTextMessageStartedEvent?.({ messageId: 'm-a' }));
    act(() => subscriber.onTextMessageContentEvent?.({ messageId: 'm-a', delta: 'hi' }));
    act(() => subscriber.onRunFinishedEvent?.({ runId: 'run-attach', outcome: { type: 'success' } }));
    expect(onRunFinished).toHaveBeenCalledTimes(1);
    expect(result.current.generating).toBe(false);
    expect(result.current.runState).toBe('idle');
  });

  // ── resume / 防重入 ──

  it('resumeRun 应乐观回填 AskUserMessage.result（卡片立即已选态，不等 TOOL_CALL_RESULT）', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'run-1' }));
    act(() =>
      subscriber.onRunFinishedEvent?.({
        runId: 'run-1',
        outcome: {
          type: 'interrupt',
          interrupts: [
            { id: 'int_001', reason: 'input_required', metadata: { question: '你叫什么？', type: 'text' } },
          ],
        },
      }),
    );
    await act(async () => {
      await result.current.resumeRun([
        { interruptId: 'int_001', status: 'resolved', payload: '张三' },
      ]);
    });
    const chats = result.current.chats as SemiMessage[];
    const askUserMsg = chats.find((m) =>
      Array.isArray(m.content) &&
      (m.content as { type: string; id?: string; result?: string }[]).some(
        (c) => c.type === 'ask_user' && c.id === 'int_001',
      ),
    );
    const askItem = (askUserMsg!.content as { type: string; id?: string; result?: string }[]).find(
      (c) => c.type === 'ask_user' && c.id === 'int_001',
    );
    expect(askItem!.result).toBe('张三');
  });

  it('resumeRun multi_select 回填用 JSON.stringify（string[] → 字符串 result）', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'run-1' }));
    act(() =>
      subscriber.onRunFinishedEvent?.({
        runId: 'run-1',
        outcome: {
          type: 'interrupt',
          interrupts: [
            { id: 'int_002', reason: 'input_required', metadata: { question: '多选？', type: 'multi_select', options: ['A', 'B'] } },
          ],
        },
      }),
    );
    await act(async () => {
      await result.current.resumeRun([
        { interruptId: 'int_002', status: 'resolved', payload: ['A', 'B'] },
      ]);
    });
    const chats = result.current.chats as SemiMessage[];
    const askUserMsg = chats.find((m) =>
      Array.isArray(m.content) &&
      (m.content as { type: string; id?: string; result?: string }[]).some(
        (c) => c.type === 'ask_user' && c.id === 'int_002',
      ),
    );
    const askItem = (askUserMsg!.content as { type: string; id?: string; result?: string }[]).find(
      (c) => c.type === 'ask_user' && c.id === 'int_002',
    );
    expect(askItem!.result).toBe('["A","B"]');
  });

  it('waiting 态 sendMessage 防重入（不触发新的 runAgent）', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'run-1' }));
    act(() => subscriber.onRunFinishedEvent?.({ runId: 'run-1', outcome: { type: 'interrupt', interrupts: [] } }));
    expect(result.current.runState).toBe('waiting');
    const callsBefore = vi.mocked(agent.runAgent).mock.calls.length;
    await act(async () => {
      await result.current.sendMessage('should be blocked');
    });
    expect(vi.mocked(agent.runAgent).mock.calls.length).toBe(callsBefore);
  });

  it('resumeRun 在 waiting 态触发 runAgent（含 resume 参数）', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'run-1' }));
    act(() => subscriber.onRunFinishedEvent?.({ runId: 'run-1', outcome: { type: 'interrupt', interrupts: [] } }));
    const callsBefore = vi.mocked(agent.runAgent).mock.calls.length;
    await act(async () => {
      await result.current.resumeRun([
        { interruptId: 'int_001', status: 'resolved', payload: '张三' },
      ]);
    });
    expect(vi.mocked(agent.runAgent).mock.calls.length).toBe(callsBefore + 1);
    const lastCall = vi.mocked(agent.runAgent).mock.calls.at(-1);
    const params = lastCall?.[0] as { resume?: unknown[] };
    expect(Array.isArray(params.resume)).toBe(true);
    expect(params.resume).toHaveLength(1);
  });

  it('resumeRun 应乐观置 generating=true + runState=running（不等 RUN_STARTED）', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'run-1' }));
    act(() => subscriber.onRunFinishedEvent?.({ runId: 'run-1', outcome: { type: 'interrupt', interrupts: [] } }));
    expect(result.current.runState).toBe('waiting');
    await act(async () => {
      await result.current.resumeRun([
        { interruptId: 'int_001', status: 'resolved', payload: '张三' },
      ]);
    });
    expect(result.current.generating).toBe(true);
    expect(result.current.runState).toBe('running');
    const chats = result.current.chats as SemiMessage[];
    const last = chats[chats.length - 1];
    expect(last.role).toBe('assistant');
    expect(last.status).toBe('in_progress');
  });

  it('resumeRun 非 waiting 态不执行', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    const callsBefore = vi.mocked(agent.runAgent).mock.calls.length;
    await act(async () => {
      await result.current.resumeRun([
        { interruptId: 'x', status: 'resolved', payload: 'y' },
      ]);
    });
    expect(vi.mocked(agent.runAgent).mock.calls.length).toBe(callsBefore);
  });

  it('resume 成功后即使 store conversationStatus 仍为 waiting 也不拉回（防竞态锁死）', async () => {
    const { result } = renderHook(() =>
      useAgUiChat({ agent, conversationStatus: 'waiting' }),
    );
    expect(result.current.runState).toBe('waiting');
    await act(async () => {
      await result.current.resumeRun([
        { interruptId: 'i1', status: 'resolved', payload: 'ans' },
      ]);
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'run-2' }));
    act(() => subscriber.onRunFinishedEvent?.({ runId: 'run-2', outcome: { type: 'success' } }));
    expect(result.current.runState).toBe('idle');
    expect(result.current.generating).toBe(false);
  });

  it('挂载时 conversationStatus=waiting 且未主动管理 → 同步为 waiting（恢复场景）', () => {
    const { result } = renderHook(() =>
      useAgUiChat({ agent, conversationStatus: 'waiting' }),
    );
    expect(result.current.runState).toBe('waiting');
  });

  // ── stopGenerate（ADR-025：abortRun 返回 ChatStopResponse 区分语义）──

  it('stopGenerate：abortRun 返回 accepted → 置 cancelled、generating=false、触发 onRunFinished', async () => {
    vi.mocked(agent.abortRun).mockResolvedValue({ status: 'accepted', message: '已写入取消标志' });
    const onRunFinished = vi.fn();
    const { result } = renderHook(() => useAgUiChat({ agent, onRunFinished }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'run-1' }));
    await act(async () => {
      result.current.stopGenerate();
    });
    expect(agent.abortRun).toHaveBeenCalledTimes(1);
    expect(result.current.generating).toBe(false);
    expect(result.current.runState).toBe('cancelled');
    const chats = result.current.chats as SemiMessage[];
    expect(chats[chats.length - 1].status).toBe('cancelled');
    expect(onRunFinished).toHaveBeenCalledTimes(1); // cancelled 是终态 → 拉历史刷新
  });

  it('stopGenerate：abortRun 返回 waiting_hint → 保持 waiting 态（不置 cancelled、不触发 onRunFinished）', async () => {
    vi.mocked(agent.abortRun).mockResolvedValue({ status: 'waiting_hint', message: '挂起中，请走 resume' });
    const onRunFinished = vi.fn();
    const { result } = renderHook(() => useAgUiChat({ agent, onRunFinished }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'run-1' }));
    act(() => subscriber.onRunFinishedEvent?.({ runId: 'run-1', outcome: { type: 'interrupt', interrupts: [] } }));
    expect(result.current.runState).toBe('waiting');
    await act(async () => {
      result.current.stopGenerate();
    });
    // waiting_hint：保持 waiting，不打断 ask_user 卡片
    expect(result.current.runState).toBe('waiting');
    expect(onRunFinished).not.toHaveBeenCalled();
    const chats = result.current.chats as SemiMessage[];
    expect(chats[chats.length - 1].status).not.toBe('cancelled');
  });

  it('stopGenerate：abortRun 返回 noop（无运行中 run）→ 置 cancelled + onRunFinished', async () => {
    vi.mocked(agent.abortRun).mockResolvedValue({ status: 'noop', message: '无运行中的 run' });
    const onRunFinished = vi.fn();
    const { result } = renderHook(() => useAgUiChat({ agent, onRunFinished }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'run-1' }));
    await act(async () => {
      result.current.stopGenerate();
    });
    expect(result.current.runState).toBe('cancelled');
    expect(onRunFinished).toHaveBeenCalledTimes(1);
  });

  // ── syncedMessages 整体替换（补充决策 4）──

  it('syncedMessages 引用变化 → 非受控模式内部 chats 被整体替换', () => {
    const initial: SemiMessage[] = [{ id: 'm1', role: 'user', content: 'hi' }];
    const { result, rerender } = renderHook<
      ReturnType<typeof useAgUiChat>,
      { synced?: SemiMessage[] }
    >(
      ({ synced }) => useAgUiChat({ agent, initialMessages: initial, syncedMessages: synced }),
      { initialProps: { synced: undefined } },
    );
    expect(result.current.chats).toEqual(initial);
    const authoritative: SemiMessage[] = [{ id: 'b1', role: 'user', content: '后端消息' }];
    rerender({ synced: authoritative });
    expect(result.current.chats).toEqual(authoritative);
  });

  it('syncedMessages 引用不变（同一 memo）→ 不触发整体替换', () => {
    const initial: SemiMessage[] = [{ id: 'm1', role: 'user', content: 'hi' }];
    const stable = initial; // 同一引用
    const { result, rerender } = renderHook(
      () => useAgUiChat({ agent, initialMessages: initial, syncedMessages: stable }),
    );
    rerender(); // 无引用变化
    expect(result.current.chats).toBe(initial);
  });

  it('受控模式：syncedMessages 不生效（由父组件回写 chats）', () => {
    const onChatsChange = vi.fn();
    const controlled: SemiMessage[] = [];
    const { result, rerender } = renderHook<
      ReturnType<typeof useAgUiChat>,
      { chats?: SemiMessage[]; synced?: SemiMessage[] }
    >(
      ({ chats, synced }) => useAgUiChat({ agent, controlledChats: chats, onChatsChange, syncedMessages: synced }),
      { initialProps: { chats: controlled, synced: undefined } },
    );
    const authoritative: SemiMessage[] = [{ id: 'b1', role: 'user', content: 'x' }];
    rerender({ chats: controlled, synced: authoritative });
    // 受控模式下 chats 由父组件驱动，syncedMessages 不接管
    expect(result.current.chats).toBe(controlled);
  });

  it('防重入：generating=true 时再 sendMessage 不触发新的 runAgent', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('first');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'run-1' })); // 进入 generating=true
    const callsBefore = vi.mocked(agent.runAgent).mock.calls.length;
    await act(async () => {
      await result.current.sendMessage('second');
    });
    expect(vi.mocked(agent.runAgent).mock.calls.length).toBe(callsBefore);
  });

  it('完全受控模式：变更经 onChatsChange 上抛，父组件重渲染后 chats 跟随', async () => {
    const onChatsChange = vi.fn();
    const initial: SemiMessage[] = [];
    const { result, rerender } = renderHook(
      ({ chats }) => useAgUiChat({ agent, controlledChats: chats, onChatsChange }),
      { initialProps: { chats: initial } },
    );
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    expect(onChatsChange).toHaveBeenCalled();
    const lastCall = onChatsChange.mock.calls.at(-1)?.[0] as SemiMessage[];
    expect(lastCall.some((m) => m.role === 'user' && m.content === 'hi')).toBe(true);
    rerender({ chats: lastCall });
    expect(result.current.chats).toBe(lastCall);
  });
});
