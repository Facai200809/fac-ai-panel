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
  onRunFinishedEvent?(p: { outcome: 'success' | 'interrupt'; interrupts?: unknown[] }): unknown;
  onRunErrorEvent?(p: { event: { message?: string; code?: string } }): unknown;
  onTextMessageContentEvent?(p: { textMessageBuffer: string }): unknown;
  onTextMessageEndEvent?(p: { textMessageBuffer: string }): unknown;
  onToolCallEndEvent?(p: {
    event: { toolCallId: string };
    toolCallName: string;
    toolCallArgs: Record<string, unknown>;
  }): unknown;
  onToolCallResultEvent?(p: { event: { toolCallId: string; content: string } }): unknown;
  onReasoningMessageContentEvent?(p: { reasoningMessageBuffer: string }): unknown;
  onReasoningMessageEndEvent?(p: { reasoningMessageBuffer: string }): unknown;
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
    // 占位消息在 sendMessage 时已插入，无需等 RUN_STARTED
    expect(result.current.generating).toBe(true);
    expect(result.current.runState).toBe('running');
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
      subscriber.onRunStartedEvent?.();
    });
    expect(result.current.generating).toBe(true);
    expect(result.current.runState).toBe('running');
    expect((result.current.chats as SemiMessage[]).length).toBe(before);
  });

  it('RUN_FINISHED 后 generating=false 且占位消息置 completed', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.());
    act(() => subscriber.onRunFinishedEvent?.({ outcome: 'success' }));
    expect(result.current.generating).toBe(false);
    expect(result.current.runState).toBe('idle');
    const chats = result.current.chats as SemiMessage[];
    expect(chats[chats.length - 1].status).toBe('completed');
  });

  it('RUN_FINISHED{interrupt} 应进入 waiting 态并追加 AskUserMessage', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.());
    act(() =>
      subscriber.onRunFinishedEvent?.({
        outcome: 'interrupt',
        interrupts: [
          {
            id: 'int_001',
            reason: 'input_required',
            metadata: { question: '你叫什么？', type: 'text' },
          },
        ],
      }),
    );
    expect(result.current.generating).toBe(false);
    expect(result.current.runState).toBe('waiting');
    // AskUserMessage 应追加到占位消息 content
    const chats = result.current.chats as SemiMessage[];
    const last = chats[chats.length - 1];
    const content = last.content as { type: string; id?: string }[];
    expect(content.some((c) => c.type === 'ask_user' && c.id === 'int_001')).toBe(true);
  });

  it('resumeRun 应乐观回填 AskUserMessage.result（卡片立即已选态，不等 TOOL_CALL_RESULT）', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.());
    act(() =>
      subscriber.onRunFinishedEvent?.({
        outcome: 'interrupt',
        interrupts: [
          {
            id: 'int_001',
            reason: 'input_required',
            metadata: { question: '你叫什么？', type: 'text' },
          },
        ],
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
    act(() => subscriber.onRunStartedEvent?.());
    act(() =>
      subscriber.onRunFinishedEvent?.({
        outcome: 'interrupt',
        interrupts: [
          {
            id: 'int_002',
            reason: 'input_required',
            metadata: { question: '多选？', type: 'multi_select', options: ['A', 'B'] },
          },
        ],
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
    act(() => subscriber.onRunStartedEvent?.());
    act(() => subscriber.onRunFinishedEvent?.({ outcome: 'interrupt', interrupts: [] }));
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
    act(() => subscriber.onRunStartedEvent?.());
    act(() => subscriber.onRunFinishedEvent?.({ outcome: 'interrupt', interrupts: [] }));
    const callsBefore = vi.mocked(agent.runAgent).mock.calls.length;
    await act(async () => {
      await result.current.resumeRun([
        { interruptId: 'int_001', status: 'resolved', payload: '张三' },
      ]);
    });
    expect(vi.mocked(agent.runAgent).mock.calls.length).toBe(callsBefore + 1);
    // 验证 resume 参数传入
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
    act(() => subscriber.onRunStartedEvent?.());
    act(() => subscriber.onRunFinishedEvent?.({ outcome: 'interrupt', interrupts: [] }));
    expect(result.current.runState).toBe('waiting');
    await act(async () => {
      await result.current.resumeRun([
        { interruptId: 'int_001', status: 'resolved', payload: '张三' },
      ]);
    });
    // resume 提交后立即进入 generating（驱动 AskUserCard 置灰 + 输入框 loading）
    expect(result.current.generating).toBe(true);
    expect(result.current.runState).toBe('running');
    // 占位消息在 resumeRun 时立即插入（loading 气泡先于 RUN_STARTED 展示）
    const chats = result.current.chats as SemiMessage[];
    const last = chats[chats.length - 1];
    expect(last.role).toBe('assistant');
    expect(last.status).toBe('in_progress');
  });

  it('resumeRun 非 waiting 态不执行', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    // idle 态直接调 resumeRun（不 WaitingGate）
    const callsBefore = vi.mocked(agent.runAgent).mock.calls.length;
    await act(async () => {
      await result.current.resumeRun([
        { interruptId: 'x', status: 'resolved', payload: 'y' },
      ]);
    });
    expect(vi.mocked(agent.runAgent).mock.calls.length).toBe(callsBefore);
  });

  it('resume 成功后即使 store conversationStatus 仍为 waiting 也不拉回（防竞态锁死）', async () => {
    // 场景：挂载时后端 waiting（effect 同步 runState=waiting），用户 resume 后后端已 active 但 store 未刷新仍为 waiting。
    // resumeRun 允许在 waiting 态执行（与 sendMessage 不同），走完整流程后 success 不应被拉回 waiting。
    const { result } = renderHook(() =>
      useAgUiChat({ agent, conversationStatus: 'waiting' }),
    );
    // 挂载时 effect 同步为 waiting（恢复场景）
    expect(result.current.runState).toBe('waiting');
    // resume（此时 runState=waiting，允许执行）
    await act(async () => {
      await result.current.resumeRun([
        { interruptId: 'i1', status: 'resolved', payload: 'ans' },
      ]);
    });
    const subscriber = getCapturedSubscriber(agent);
    // 模拟 resume 触发的新一轮 run 成功结束
    act(() => subscriber.onRunStartedEvent?.());
    act(() => subscriber.onRunFinishedEvent?.({ outcome: 'success' }));
    // 关键断言：success 后应为 idle，而非被 conversationStatus=waiting 拉回 waiting
    expect(result.current.runState).toBe('idle');
    expect(result.current.generating).toBe(false);
  });

  it('挂载时 conversationStatus=waiting 且未主动管理 → 同步为 waiting（恢复场景）', () => {
    const { result } = renderHook(() =>
      useAgUiChat({ agent, conversationStatus: 'waiting' }),
    );
    expect(result.current.runState).toBe('waiting');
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

  it('TEXT_MESSAGE_END 应补全最后一段 delta（CONTENT 滞后一个 delta）', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.());
    // CONTENT 收到的是不含当前 delta 的 buffer（ag-ui 语义）
    act(() => subscriber.onTextMessageContentEvent?.({ textMessageBuffer: '前半句' }));
    act(() => subscriber.onTextMessageEndEvent?.({ textMessageBuffer: '前半句后半句' }));
    const chats = result.current.chats as SemiMessage[];
    const last = chats[chats.length - 1];
    const content = last.content as { type: string; content: { type: string; text: string }[] }[];
    const text = content.find((c) => c.type === 'message');
    expect(text!.content[0].text).toBe('前半句后半句');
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
    const content = last.content as { type: string; children?: Array<{ id: string; result?: string }> }[];
    const group = content.find((c) => c.type === 'tool_call_group');
    expect(group).toBeDefined();
    const tc = group!.children!.find((c) => c.id === 'tc1');
    expect(tc).toBeDefined();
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

  it('REASONING_MESSAGE_END 应补全最后一段 delta（CONTENT 滞后一个 delta）', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.());
    // CONTENT 收到的是不含当前 delta 的 buffer（ag-ui 语义）
    act(() => subscriber.onReasoningMessageContentEvent?.({ reasoningMessageBuffer: '思考中' }));
    act(() => subscriber.onReasoningMessageEndEvent?.({ reasoningMessageBuffer: '思考中收尾' }));
    const chats = result.current.chats as SemiMessage[];
    const last = chats[chats.length - 1];
    const content = last.content as { type: string; content: { text: string }[] }[];
    const reasoning = content.find((c) => c.type === 'reasoning');
    expect(reasoning).toBeDefined();
    expect(reasoning!.content[0].text).toBe('思考中收尾');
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
