// use-ag-ui-chat.test.ts
// hook 状态机测试：验证 ag-ui 事件 → chats 状态、受控/半受控、发送/停止/防重入。
// 用 @testing-library/react 的 renderHook 渲染，手动调用 subscriber 回调模拟事件流。
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { AbstractAgent } from '@ag-ui/client';

import { useAgUiChat } from '@/components/f-ai-chat/use-ag-ui-chat';
import type { SemiMessage } from '@/components/f-ai-chat/ag-ui-adapter';

// ── mock agent 工厂 ──
function createMockAgent(): AbstractAgent {
  return {
    threadId: 'test-thread',
    messages: [],
    state: {},
    isRunning: false,
    runAgent: vi.fn().mockResolvedValue({ result: undefined, newMessages: [] }),
    abortRun: vi.fn(),
    subscribe: vi.fn(() => ({ unsubscribe: vi.fn() })),
    addMessage: vi.fn(),
    setMessages: vi.fn(),
  } as unknown as AbstractAgent;
}

/**
 * 测试用最小化 subscriber 接口：只声明 hook 实际读取的回调字段。
 * 用具体窄接口断言收窄（非 as any / as unknown），便于以最小 payload 模拟事件。
 */
interface TestSubscriber {
  onRunStartedEvent?(p?: unknown): unknown;
  onRunFinishedEvent?(p?: unknown): unknown;
  onRunErrorEvent?(p: { event: { message?: string; code?: string } }): unknown;
  onTextMessageContentEvent?(p: { textMessageBuffer: string }): unknown;
  onToolCallEndEvent?(p: {
    event: { toolCallId: string };
    toolCallName: string;
    toolCallArgs: Record<string, unknown>;
  }): unknown;
  onToolCallResultEvent?(p: { event: { toolCallId: string; content: string } }): unknown;
  onReasoningMessageContentEvent?(p: { reasoningMessageBuffer: string }): unknown;
}

// 从 mockAgent.runAgent 调用中提取最近一次的 subscriber（断言到窄接口）
function getCapturedSubscriber(agent: AbstractAgent): TestSubscriber {
  const calls = vi.mocked(agent.runAgent).mock.calls;
  const last = calls.at(-1);
  if (!last) throw new Error('runAgent 未被调用');
  //subscriber 是 runAgent 第二参数
  return last[1] as TestSubscriber;
}

describe('useAgUiChat', () => {
  let agent: AbstractAgent;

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

  it('sendMessage 应追加 role=user 的用户消息并触发 runAgent', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const chats = result.current.chats as SemiMessage[];
    const last = chats[chats.length - 1];
    expect(last.role).toBe('user');
    expect(last.content).toBe('hi');
    expect(agent.runAgent).toHaveBeenCalledTimes(1);
  });

  it('RUN_STARTED 后 generating=true 且追加 in_progress 的助手占位消息', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => {
      subscriber.onRunStartedEvent?.();
    });
    expect(result.current.generating).toBe(true);
    expect(result.current.runState).toBe('running');
    const chats = result.current.chats as SemiMessage[];
    const last = chats[chats.length - 1];
    expect(last.role).toBe('assistant');
    expect(last.status).toBe('in_progress');
  });

  it('RUN_FINISHED 后 generating=false 且占位消息置 completed', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.());
    act(() => subscriber.onRunFinishedEvent?.());
    expect(result.current.generating).toBe(false);
    expect(result.current.runState).toBe('idle');
    const chats = result.current.chats as SemiMessage[];
    expect(chats[chats.length - 1].status).toBe('completed');
  });

  it('RUN_ERROR 应触发 onError、占位消息置 failed 且 runState=error', async () => {
    const onError = vi.fn();
    const { result } = renderHook(() => useAgUiChat({ agent, onError }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.());
    act(() => subscriber.onRunErrorEvent?.({ event: { message: 'boom' } }));
    expect(onError).toHaveBeenCalledTimes(1);
    expect(result.current.runState).toBe('error');
    const chats = result.current.chats as SemiMessage[];
    expect(chats[chats.length - 1].status).toBe('failed');
  });

  it('TEXT_MESSAGE_CONTENT 应更新占位消息的文本块', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.());
    act(() => subscriber.onTextMessageContentEvent?.({ textMessageBuffer: 'hello world' }));
    const chats = result.current.chats as SemiMessage[];
    const last = chats[chats.length - 1];
    const content = last.content as { type: string; content: { type: string; text: string }[] }[];
    expect(content.some((c) => c.type === 'message' && c.content[0].text === 'hello world')).toBe(true);
  });

  it('TOOL_CALL_END + TOOL_CALL_RESULT 应追加工具调用并附加结果', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.());
    act(() =>
      subscriber.onToolCallEndEvent?.({
        event: { toolCallId: 'tc1' },
        toolCallName: 'search',
        toolCallArgs: { q: 'a' },
      }),
    );
    act(() =>
      subscriber.onToolCallResultEvent?.({
        event: { toolCallId: 'tc1', content: '{"ok":true}' },
      }),
    );
    const chats = result.current.chats as SemiMessage[];
    const last = chats[chats.length - 1];
    const content = last.content as { type: string; call_id?: string; result?: string }[];
    const tc = content.find((c) => c.type === 'custom_tool_call');
    expect(tc).toBeDefined();
    expect(tc!.call_id).toBe('tc1');
    expect(tc!.result).toBe('{"ok":true}');
  });

  it('REASONING_MESSAGE_CONTENT 应更新思考块', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.());
    act(() => subscriber.onReasoningMessageContentEvent?.({ reasoningMessageBuffer: 'think' }));
    const chats = result.current.chats as SemiMessage[];
    const last = chats[chats.length - 1];
    const content = last.content as { type: string; content: { text: string }[] }[];
    const reasoning = content.find((c) => c.type === 'reasoning');
    expect(reasoning).toBeDefined();
    expect(reasoning!.content[0].text).toBe('think');
  });

  it('stopGenerate 应置占位消息为 cancelled、generating=false 且调用 abortRun', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.());
    act(() => result.current.stopGenerate());
    expect(agent.abortRun).toHaveBeenCalled();
    expect(result.current.generating).toBe(false);
    expect(result.current.runState).toBe('cancelled');
    const chats = result.current.chats as SemiMessage[];
    expect(chats[chats.length - 1].status).toBe('cancelled');
  });

  it('防重入：generating=true 时再 sendMessage 不触发新的 runAgent', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('first');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.()); // 进入 generating=true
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
    // 受控模式：组件自管的 chats 不变，由父组件驱动；模拟父组件回填新 chats
    rerender({ chats: lastCall });
    expect(result.current.chats).toBe(lastCall);
  });
});
