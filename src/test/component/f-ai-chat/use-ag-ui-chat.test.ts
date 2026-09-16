// use-ag-ui-chat.test.ts
// hook 状态机测试：验证两段式事件（messageId 键控）→ chats 状态、受控/半受控、发送/停止/防重入、防御式增量模型。
// 用 @testing-library/react 的 renderHook 渲染，手动调用 subscriber 回调模拟事件流。
// 决策依据：ADR-006（防御式增量模型 / runId 守卫 / 终态刷新）。
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { ChatAgentSurface } from '@/schemas/agent';

import { useAgUiChat } from '@/components/f-ai-chat/use-ag-ui-chat';
import type { SemiMessage } from '@/components/f-ai-chat/ag-ui-adapter';

// ── mock agent 工厂 ──
function createMockAgent(): ChatAgentSurface {
  return {
    threadId: 'test-thread',
    messages: [],
    isRunning: false,
    runAgent: vi.fn().mockResolvedValue({ thread: 'thread-1', accepted: true }),
    abortRun: vi.fn(),
    connect: vi.fn(),
    dispose: vi.fn(),
    attach: vi.fn(),
    addMessage: vi.fn(),
    setMessages: vi.fn(),
    ensureThreadId: vi.fn(async function (this: unknown) {
      // 模拟惰性建会话：ensureThreadId 后回填 threadId（草稿 → 真实会话）
      (this as { threadId: string | null }).threadId = 'test-thread';
    }) as unknown as () => Promise<void>,
  } as unknown as ChatAgentSurface;
}

/**
 * 测试用最小化 subscriber 接口：只声明 hook 实际读取的回调字段（对齐 schemas/agent 的 AgentSubscriber 形状）。
 * 用具体窄接口断言收窄（非 as any），便于以最小 payload 模拟新事件语义。
 */
interface TestSubscriber {
  onRunStartedEvent?(p: { runId: string }): unknown;
  onRunFinishedEvent?(p: { runId: string; outcome: { type: 'success' | 'interrupt'; interrupts?: unknown[] } }): unknown;
  onRunErrorEvent?(p: { runId: string; message?: string }): unknown;
  onTextMessageStartedEvent?(p: { messageId: string }): unknown;
  onTextMessageContentEvent?(p: { messageId: string; delta: string }): unknown;
  onTextMessageEndEvent?(p: { messageId: string; textMessageBuffer?: string }): unknown;
  onReasoningMessageStartedEvent?(p: { messageId: string }): unknown;
  onReasoningMessageContentEvent?(p: { messageId: string; delta: string }): unknown;
  onReasoningMessageEndEvent?(p: { messageId: string; reasoningMessageBuffer?: string }): unknown;
  onToolCallStartedEvent?(p: { toolCallId: string; toolCallName?: string }): unknown;
  onToolCallArgsEvent?(p: { toolCallId: string; delta: string }): unknown;
  onToolCallEndEvent?(p: { toolCallId: string; toolCallName: string; toolCallArgs: Record<string, unknown> }): unknown;
  onToolCallResultEvent?(p: { toolCallId: string; content: string; isError?: boolean }): unknown;
}

// 从 mockAgent.runAgent 调用中提取最近一次的 subscriber（断言到窄接口）
function getCapturedSubscriber(agent: ChatAgentSurface): TestSubscriber {
  const calls = vi.mocked(agent.runAgent).mock.calls;
  const last = calls.at(-1);
  if (!last) throw new Error('runAgent 未被调用');
  // subscriber 是 runAgent 第二参数
  return last[1] as TestSubscriber;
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

  it('sendMessage 带挂起附件（无 path）→ 惰性建会话后逐个上传，回填 path 并生成 file 块', async () => {
    const uploadFile = vi.fn().mockImplementation(async (_cid: string, file: File) => ({
      filename: file.name,
      path: `uploads/${file.name}`,
      size: 3,
    }));
    // 无会话（草稿）：threadId 为空
    agent.threadId = null as unknown as string;
    const ensureSpy = agent.ensureThreadId as unknown as ReturnType<typeof vi.fn>;
    const { result } = renderHook(() => useAgUiChat({ agent, uploadFile }));
    const f1 = { name: 'a.csv', size: 1 } as File;
    const f2 = { name: 'b.pdf', size: 2 } as File;
    await act(async () => {
      await result.current.sendMessage('分析', [{ file: f1, name: 'a.csv' }, { file: f2, name: 'b.pdf' }]);
    });
    // 草稿无会话 → 触发 ensureThreadId（幂等建会话）
    expect(ensureSpy).toHaveBeenCalledTimes(1);
    // 挂起文件逐一上传到同会话
    expect(uploadFile).toHaveBeenCalledTimes(2);
    expect(uploadFile).toHaveBeenNthCalledWith(1, 'test-thread', f1);
    expect(uploadFile).toHaveBeenNthCalledWith(2, 'test-thread', f2);
    // 用户消息 content 为 [message 项, ...file 项]
    const chats = result.current.chats as SemiMessage[];
    const userMsg = chats.find((m) => m.role === 'user');
    const content = userMsg!.content as Array<{ type: string; path?: string; content?: { type: string; text: string }[] }>;
    expect(content[0].type).toBe('message');
    expect(content[0].content?.[0].text).toBe('分析');
    expect(content.slice(1).map((c) => c.path)).toEqual(['uploads/a.csv', 'uploads/b.pdf']);
  });

  it('sendMessage 附件已带 path（续聊 attach 即传）→ 不再调 uploadFile，直接入 file 块', async () => {
    const uploadFile = vi.fn();
    const { result } = renderHook(() => useAgUiChat({ agent, uploadFile }));
    await act(async () => {
      await result.current.sendMessage('继续', [{ file: { name: 'a.csv' } as File, name: 'a.csv', path: 'uploads/a.csv' }]);
    });
    expect(uploadFile).not.toHaveBeenCalled();
    const chats = result.current.chats as SemiMessage[];
    const userMsg = chats.find((m) => m.role === 'user');
    const content = userMsg!.content as Array<{ type: string; path?: string }>;
    expect(content.filter((c) => c.type === 'file').map((c) => c.path)).toEqual(['uploads/a.csv']);
  });

  it('sendMessage 带挂起附件但未注入 uploadFile → 报错且不触发 runAgent', async () => {
    const onError = vi.fn();
    const { result } = renderHook(() => useAgUiChat({ agent, onError }));
    await act(async () => {
      await result.current.sendMessage('带文件', [{ file: { name: 'a.csv' } as File, name: 'a.csv' }]);
    });
    expect(onError).toHaveBeenCalledTimes(1);
    expect(agent.runAgent).not.toHaveBeenCalled();
  });

  it('sendMessage 应乐观置 generating=true + runState=running（不等 RUN_STARTED）', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    expect(result.current.generating).toBe(true);
    expect(result.current.runState).toBe('running');
    const chats = result.current.chats as SemiMessage[];
    expect(chats[chats.length - 1].status).toBe('in_progress');
  });

  it('RUN_STARTED 检测到已有占位后不重复插入', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const before = (result.current.chats as SemiMessage[]).length;
    const subscriber = getCapturedSubscriber(agent);
    act(() => {
      subscriber.onRunStartedEvent?.({ runId: 'r1' });
    });
    expect((result.current.chats as SemiMessage[]).length).toBe(before);
  });

  it('RUN_STARTED 应触发 onRunStarted 回调（pages 同步会话列表 status）', async () => {
    const onRunStarted = vi.fn();
    const { result } = renderHook(() => useAgUiChat({ agent, onRunStarted }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'r1' }));
    expect(onRunStarted).toHaveBeenCalledTimes(1);
  });

  it('RUN_FINISHED 后 generating=false 且占位消息置 completed，并触发 onRunFinished', async () => {
    const onRunFinished = vi.fn();
    const { result } = renderHook(() => useAgUiChat({ agent, onRunFinished }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'r1' }));
    act(() => subscriber.onRunFinishedEvent?.({ runId: 'r1', outcome: { type: 'success' } }));
    expect(result.current.generating).toBe(false);
    expect(result.current.runState).toBe('idle');
    expect(onRunFinished).toHaveBeenCalledTimes(1);
    const chats = result.current.chats as SemiMessage[];
    expect(chats[chats.length - 1].status).toBe('completed');
  });

  it('RUN_FINISHED{interrupt} 应进入 waiting 态并追加 AskUserMessage（不触发 onRunFinished）', async () => {
    const onRunFinished = vi.fn();
    const { result } = renderHook(() => useAgUiChat({ agent, onRunFinished }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'r1' }));
    act(() =>
      subscriber.onRunFinishedEvent?.({
        runId: 'r1',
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
    // waiting 是暂停非终态，不触发终态刷新
    expect(onRunFinished).not.toHaveBeenCalled();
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
    act(() => subscriber.onRunStartedEvent?.({ runId: 'r1' }));
    act(() =>
      subscriber.onRunFinishedEvent?.({
        runId: 'r1',
        outcome: {
          type: 'interrupt',
          interrupts: [{ id: 'int_001', reason: 'input_required', metadata: { question: '你叫什么？', type: 'text' } }],
        },
      }),
    );
    await act(async () => {
      await result.current.resumeRun([{ interruptId: 'int_001', status: 'resolved', payload: '张三' }]);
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
    act(() => subscriber.onRunStartedEvent?.({ runId: 'r1' }));
    act(() =>
      subscriber.onRunFinishedEvent?.({
        runId: 'r1',
        outcome: {
          type: 'interrupt',
          interrupts: [
            { id: 'int_002', reason: 'input_required', metadata: { question: '多选？', type: 'multi_select', options: ['A', 'B'] } },
          ],
        },
      }),
    );
    await act(async () => {
      await result.current.resumeRun([{ interruptId: 'int_002', status: 'resolved', payload: ['A', 'B'] }]);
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
    act(() => subscriber.onRunStartedEvent?.({ runId: 'r1' }));
    act(() => subscriber.onRunFinishedEvent?.({ runId: 'r1', outcome: { type: 'interrupt', interrupts: [] } }));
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
    act(() => subscriber.onRunStartedEvent?.({ runId: 'r1' }));
    act(() => subscriber.onRunFinishedEvent?.({ runId: 'r1', outcome: { type: 'interrupt', interrupts: [] } }));
    const callsBefore = vi.mocked(agent.runAgent).mock.calls.length;
    await act(async () => {
      await result.current.resumeRun([{ interruptId: 'int_001', status: 'resolved', payload: '张三' }]);
    });
    expect(vi.mocked(agent.runAgent).mock.calls.length).toBe(callsBefore + 1);
    const lastCall = vi.mocked(agent.runAgent).mock.calls.at(-1);
    const params = lastCall?.[0] as { resume?: unknown[] };
    expect(Array.isArray(params.resume)).toBe(true);
    expect(params.resume).toHaveLength(1);
  });

  it('resumeRun 非 waiting 态不执行', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    const callsBefore = vi.mocked(agent.runAgent).mock.calls.length;
    await act(async () => {
      await result.current.resumeRun([{ interruptId: 'x', status: 'resolved', payload: 'y' }]);
    });
    expect(vi.mocked(agent.runAgent).mock.calls.length).toBe(callsBefore);
  });

  it('resume 成功后即使 store conversationStatus 仍为 waiting 也不拉回（防竞态锁死）', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent, conversationStatus: 'waiting' }));
    expect(result.current.runState).toBe('waiting');
    await act(async () => {
      await result.current.resumeRun([{ interruptId: 'i1', status: 'resolved', payload: 'ans' }]);
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'r2' }));
    act(() => subscriber.onRunFinishedEvent?.({ runId: 'r2', outcome: { type: 'success' } }));
    expect(result.current.runState).toBe('idle');
    expect(result.current.generating).toBe(false);
  });

  it('挂载时 conversationStatus=waiting 且未主动管理 → 同步为 waiting + generating=true（恢复场景，锁定输入）', () => {
    const { result } = renderHook(() => useAgUiChat({ agent, conversationStatus: 'waiting' }));
    expect(result.current.runState).toBe('waiting');
    expect(result.current.generating).toBe(true);
  });

  it('挂载时 conversationStatus=running → generating=true 且 runState=running（锁定输入框，切换会话恢复场景）', () => {
    const { result } = renderHook(() => useAgUiChat({ agent, conversationStatus: 'running' }));
    expect(result.current.generating).toBe(true);
    expect(result.current.runState).toBe('running');
  });

  it('挂载时 conversationStatus=active（初始状态，不执行）→ 不锁定（generating=false, runState=idle）', () => {
    const { result } = renderHook(() => useAgUiChat({ agent, conversationStatus: 'active' }));
    expect(result.current.generating).toBe(false);
    expect(result.current.runState).toBe('idle');
  });

  it('挂载时 conversationStatus=completed（草稿虚拟态）→ 不锁定（generating=false）', () => {
    const { result } = renderHook(() => useAgUiChat({ agent, conversationStatus: 'completed' }));
    expect(result.current.generating).toBe(false);
    expect(result.current.runState).toBe('idle');
  });

  it('RUN_ERROR 应触发 onError、占位消息置 failed、runState=error 且触发 onRunFinished', async () => {
    const onError = vi.fn();
    const onRunFinished = vi.fn();
    const { result } = renderHook(() => useAgUiChat({ agent, onError, onRunFinished }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'r1' }));
    act(() => subscriber.onRunErrorEvent?.({ runId: 'r1', message: 'boom' }));
    expect(onError).toHaveBeenCalledTimes(1);
    expect(result.current.runState).toBe('error');
    expect(onRunFinished).toHaveBeenCalledTimes(1);
    const chats = result.current.chats as SemiMessage[];
    expect(chats[chats.length - 1].status).toBe('failed');
  });

  // ── 防御式增量模型（ADR-006 核心）──
  // 事件时序：RUN_STARTED → TEXT_MESSAGE_STARTED{mid} → CONTENT{mid,delta} → ... → END{mid}
  it('TEXT_MESSAGE_STARTED + CONTENT + END 应按 messageId 累积文本并更新占位消息', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'r1' }));
    act(() => subscriber.onTextMessageStartedEvent?.({ messageId: 'mtext' }));
    act(() => subscriber.onTextMessageContentEvent?.({ messageId: 'mtext', delta: '你' }));
    act(() => subscriber.onTextMessageContentEvent?.({ messageId: 'mtext', delta: '好' }));
    act(() => subscriber.onTextMessageEndEvent?.({ messageId: 'mtext' }));
    const chats = result.current.chats as SemiMessage[];
    const last = chats[chats.length - 1];
    const textItem = (last.content as { id?: string; content: { text: string }[] }[]).find(
      (c) => c.id === 'mtext',
    );
    // CONTENT 给原始 delta，hook 按 messageId 累积；END 无 buffer 时保持累积结果
    expect(textItem!.content[0].text).toBe('你好');
  });

  it('流式孤儿 delta（未收到过对应 STARTED）应静默丢弃不建脏数据', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'r1' }));
    // 直接收到 CONTENT{orphan}（对应 STARTED 在断线窗口内丢失），无任何 messageId 命中项
    act(() => subscriber.onTextMessageContentEvent?.({ messageId: 'orphan', delta: '断线残留' }));
    act(() => subscriber.onTextMessageEndEvent?.({ messageId: 'orphan' }));
    const chats = result.current.chats as SemiMessage[];
    const last = chats[chats.length - 1];
    const content = last.content as { id?: string }[];
    // 无 content 项遗留（无孤儿建脏数据），占位消息仍为空内容
    expect(content.some((c) => c.id === 'orphan')).toBe(false);
  });

  it('END 携带完整 buffer 时兜底替换（补齐断线窗口丢失的 delta）', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'r1' }));
    act(() => subscriber.onTextMessageStartedEvent?.({ messageId: 'mtext' }));
    // CONTENT 收到部分 delta
    act(() => subscriber.onTextMessageContentEvent?.({ messageId: 'mtext', delta: '前半句' }));
    // END 携带后端完整 buffer → 兜底替换（SUM 语义）
    act(() => subscriber.onTextMessageEndEvent?.({ messageId: 'mtext', textMessageBuffer: '前半句后半句' }));
    const chats = result.current.chats as SemiMessage[];
    const last = chats[chats.length - 1];
    const textItem = (last.content as { id?: string; content: { text: string }[] }[]).find(
      (c) => c.id === 'mtext',
    );
    expect(textItem!.content[0].text).toBe('前半句后半句');
  });

  it('REASONING_MESSAGE 同构：按 messageId 累积思考并在 END 收尾（单轮平铺为单条，不标注 count）', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'r1' }));
    act(() => subscriber.onReasoningMessageStartedEvent?.({ messageId: 'mthink' }));
    act(() => subscriber.onReasoningMessageContentEvent?.({ messageId: 'mthink', delta: '思考中' }));
    act(() => subscriber.onReasoningMessageEndEvent?.({ messageId: 'mthink', reasoningMessageBuffer: '思考中收尾' }));
    const chats = result.current.chats as SemiMessage[];
    const last = chats[chats.length - 1];
    // 单轮思考 → 平铺为单条 type:'reasoning' 项（不标注 count）
    const content = last.content as { type?: string; count?: number; content: { text: string }[] }[];
    const reasoningItems = content.filter((c) => c.type === 'reasoning');
    expect(reasoningItems).toHaveLength(1);
    expect(reasoningItems[0].count).toBeUndefined();
    expect(reasoningItems[0].content[0].text).toBe('思考中收尾');
  });

  it('多轮思考被工具调用隔断 → 各自平铺为独立思考项（不聚合、不标注 count）', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'r1' }));
    // 第一轮思考
    act(() => subscriber.onReasoningMessageStartedEvent?.({ messageId: 'rnd1' }));
    act(() => subscriber.onReasoningMessageContentEvent?.({ messageId: 'rnd1', delta: '第一轮' }));
    act(() => subscriber.onReasoningMessageEndEvent?.({ messageId: 'rnd1', reasoningMessageBuffer: '第一轮' }));
    // 第二轮思考（多轮推理之间穿插工具调用）
    act(() => subscriber.onToolCallStartedEvent?.({ toolCallId: 'tc1', toolCallName: 'search' }));
    act(() => subscriber.onToolCallEndEvent?.({ toolCallId: 'tc1', toolCallName: 'search', toolCallArgs: { q: 'a' } }));
    act(() => subscriber.onReasoningMessageStartedEvent?.({ messageId: 'rnd2' }));
    act(() => subscriber.onReasoningMessageContentEvent?.({ messageId: 'rnd2', delta: '第二轮' }));
    act(() => subscriber.onReasoningMessageEndEvent?.({ messageId: 'rnd2', reasoningMessageBuffer: '第二轮' }));
    const chats = result.current.chats as SemiMessage[];
    const last = chats[chats.length - 1];
    const content = last.content as { type?: string; count?: number; content: { text: string }[] }[];
    // 多轮思考（即便被工具调用隔断）→ 各自独立为一条 reasoning，均不标注 count
    const reasoningItems = content.filter((c) => c.type === 'reasoning');
    expect(reasoningItems).toHaveLength(2);
    expect(reasoningItems.every((c) => c.count === undefined)).toBe(true);
    // 各轮文本按起始顺序保留
    expect(reasoningItems.map((c) => c.content[0].text)).toEqual(['第一轮', '第二轮']);
  });

  it('TOOL_CALL_START + END + RESULT 应追加工具调用并附加结果', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'r1' }));
    act(() => subscriber.onToolCallStartedEvent?.({ toolCallId: 'tc1', toolCallName: 'search' }));
    act(() =>
      subscriber.onToolCallEndEvent?.({
        toolCallId: 'tc1',
        toolCallName: 'search',
        toolCallArgs: { q: 'a' },
      }),
    );
    act(() => subscriber.onToolCallResultEvent?.({ toolCallId: 'tc1', content: '{"ok":true}' }));
    const chats = result.current.chats as SemiMessage[];
    const last = chats[chats.length - 1];
    const content = last.content as Array<{ type: string; id?: string; result?: string }>;
    const tc = content.find((c) => c.type === 'tool_call' && c.id === 'tc1');
    expect(tc).toBeDefined();
    expect(tc!.result).toBe('{"ok":true}');
  });

  it('finish 工具 → 直接丢弃不渲染（START 带名登记 id，END 无名的空串也被按 id 兜底丢弃，不建空名卡）', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'r1' }));
    // 真实序列：START 带 name=finish；TOOL_CALL_END 往往不带 name（空串）；仍有 RESULT
    act(() => subscriber.onToolCallStartedEvent?.({ toolCallId: 'finish_1', toolCallName: 'finish' }));
    act(() => subscriber.onToolCallArgsEvent?.({ toolCallId: 'finish_1', delta: '{"summary":"已完成"}' }));
    act(() => subscriber.onToolCallEndEvent?.({ toolCallId: 'finish_1', toolCallName: '', toolCallArgs: { summary: '已完成' } }));
    act(() => subscriber.onToolCallResultEvent?.({ toolCallId: 'finish_1', content: 'ok' }));
    const chats = result.current.chats as SemiMessage[];
    const last = chats[chats.length - 1];
    const content = (last.content ?? []) as Array<{ type: string; id?: string }>;
    // finish 全程不建任何 tool_call 项：既无带 id 的，也无 END 空名误建的空名卡
    expect(content.some((c) => c.type === 'tool_call' && c.id === 'finish_1')).toBe(false);
    expect(content.some((c) => c.type === 'tool_call')).toBe(false);
  });

  it('TOOL_CALL_ARGS 增量累积成缓冲：END 不带 args 时回退解析（ADR-016 决策 2）', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'r1' }));
    // 入参分片到达：START → ARGS(delta) → ARGS(delta) → END 剥离 args
    act(() => subscriber.onToolCallStartedEvent?.({ toolCallId: 'tc_args', toolCallName: 'search' }));
    act(() => subscriber.onToolCallArgsEvent?.({ toolCallId: 'tc_args', delta: '{"q":' }));
    act(() => subscriber.onToolCallArgsEvent?.({ toolCallId: 'tc_args', delta: '"x"}' }));
    // 中间态不写入 chats（半截 JSON 不可渲染）
    let tc = ((result.current.chats as SemiMessage[]).at(-1)!.content as Array<{ type: string; id?: string; args?: Record<string, unknown> }>).find(
      (c) => c.type === 'tool_call' && c.id === 'tc_args',
    );
    expect(tc!.args).toEqual({});
    // END 未携带 args（空对象）→ 回退缓冲拼接后解析
    act(() => subscriber.onToolCallEndEvent?.({ toolCallId: 'tc_args', toolCallName: 'search', toolCallArgs: {} }));
    tc = ((result.current.chats as SemiMessage[]).at(-1)!.content as Array<{ type: string; id?: string; args?: Record<string, unknown> }>).find(
      (c) => c.type === 'tool_call' && c.id === 'tc_args',
    );
    expect(tc!.args).toEqual({ q: 'x' });
  });

  it('END 携带完整 args 时以它为权威，缓冲不参与；缓冲用后即清（残留不污染下一 run）', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'r1' }));
    act(() => subscriber.onToolCallStartedEvent?.({ toolCallId: 'tc2', toolCallName: 'search' }));
    act(() => subscriber.onToolCallArgsEvent?.({ toolCallId: 'tc2', delta: '{"stale":true}' }));
    // END 带来权威 args → 采用 END 值，而非缓冲里的 stale
    act(() => subscriber.onToolCallEndEvent?.({ toolCallId: 'tc2', toolCallName: 'search', toolCallArgs: { fresh: 1 } }));
    let tc = ((result.current.chats as SemiMessage[]).at(-1)!.content as Array<{ type: string; id?: string; args?: Record<string, unknown> }>).find(
      (c) => c.type === 'tool_call' && c.id === 'tc2',
    );
    expect(tc!.args).toEqual({ fresh: 1 });

    // 同一 run 内二次 END（迟到重发）不带 args：缓冲已清 → 空对象，不回落到 stale
    act(() => subscriber.onToolCallEndEvent?.({ toolCallId: 'tc2', toolCallName: 'search', toolCallArgs: {} }));
    tc = ((result.current.chats as SemiMessage[]).at(-1)!.content as Array<{ type: string; id?: string; args?: Record<string, unknown> }>).find(
      (c) => c.type === 'tool_call' && c.id === 'tc2',
    );
    // upsertToolCall 的合并语义会保留旧的非空 args（防御「迟到 END 冲掉已有入参」）→ 仍为 END 首次值
    expect(tc!.args).toEqual({ fresh: 1 });
  });

  it('TOOL_CALL_START 即建项（尚无 result → loading），迟到 END 不带 name/args 不覆盖已建名称', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'r1' }));
    // START 建项：工具名来自 START，暂无 result（hasResult=false → loading）
    act(() => subscriber.onToolCallStartedEvent?.({ toolCallId: 'tc_live', toolCallName: 'web_search' }));
    let chats = result.current.chats as SemiMessage[];
    let last = chats[chats.length - 1];
    let tc = (last.content as Array<{ type: string; id?: string; name?: string; result?: string }>).find(
      (c) => c.type === 'tool_call' && c.id === 'tc_live',
    );
    expect(tc).toBeDefined();
    expect(tc!.name).toBe('web_search');
    expect(tc!.result).toBeUndefined(); // 无 result → loading
    // 迟到 END 只带 toolCallId（后端兜底 name='' / args={}）→ 不应覆盖已建名称
    act(() => subscriber.onToolCallEndEvent?.({ toolCallId: 'tc_live', toolCallName: '', toolCallArgs: {} }));
    chats = result.current.chats as SemiMessage[];
    last = chats[chats.length - 1];
    tc = (last.content as Array<{ type: string; id?: string; name?: string; result?: string }>).find(
      (c) => c.type === 'tool_call' && c.id === 'tc_live',
    );
    expect(tc!.name).toBe('web_search'); // 保留 START 名称，未被空 END 覆盖
    // RESULT 回填后 hasResult=true（渲染为完成态）
    act(() => subscriber.onToolCallResultEvent?.({ toolCallId: 'tc_live', content: '{"ok":true}' }));
    chats = result.current.chats as SemiMessage[];
    last = chats[chats.length - 1];
    tc = (last.content as Array<{ type: string; id?: string; name?: string; result?: string }>).find(
      (c) => c.type === 'tool_call' && c.id === 'tc_live',
    );
    expect(tc!.result).toBe('{"ok":true}');
  });

  it('时序乱序：END/RESULT 先于 START 到达 → 先挂起不渲染，START 到达后配对合入（name/args/result）', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'r1' }));
    // END 先到：chats 中尚无对应 tool_call 项（无主）→ 挂起，不渲染
    act(() =>
      subscriber.onToolCallEndEvent?.({
        toolCallId: 'tc_race',
        toolCallName: 'search',
        toolCallArgs: { q: 'x' },
      }),
    );
    // RESULT 先到：无主 → 挂起，不渲染
    act(() => subscriber.onToolCallResultEvent?.({ toolCallId: 'tc_race', content: '{"ok":true}' }));
    let chats = result.current.chats as SemiMessage[];
    let content = (chats.at(-1)!.content ?? []) as { type: string; id?: string }[];
    // 先不丢也不渲染：无 tool_call 项出现（无 loading 卡、无空名卡）
    expect(content.some((c) => c.type === 'tool_call' && c.id === 'tc_race')).toBe(false);
    // START 迟到 → 直接配对：建项即带 name/args/result（跳过一次 loading 闪烁）
    act(() => subscriber.onToolCallStartedEvent?.({ toolCallId: 'tc_race', toolCallName: 'search' }));
    chats = result.current.chats as SemiMessage[];
    const tc = (chats.at(-1)!.content as Array<{
      type?: string;
      id?: string;
      name?: string;
      args?: Record<string, unknown>;
      result?: string;
    }>).find((c) => c.type === 'tool_call' && c.id === 'tc_race');
    expect(tc).toBeDefined();
    expect(tc!.name).toBe('search');
    expect(tc!.args).toEqual({ q: 'x' });
    expect(tc!.result).toBe('{"ok":true}');
  });

  it('无主 TOOL_CALL_RESULT 挂起不渲染，迟到 START 配对时连同 is_error 一并回填', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'r1' }));
    // 仅 RESULT 先到（无 START / 无 END）→ 挂起，不渲染
    act(() => subscriber.onToolCallResultEvent?.({ toolCallId: 'tc_err', content: 'boom', isError: true }));
    let chats = result.current.chats as SemiMessage[];
    expect((chats.at(-1)!.content as { id?: string }[]).some((c) => c.id === 'tc_err')).toBe(false);
    // START 迟到 → 配对建项并带 is_error=true
    act(() => subscriber.onToolCallStartedEvent?.({ toolCallId: 'tc_err', toolCallName: 'search' }));
    chats = result.current.chats as SemiMessage[];
    const tc = (chats.at(-1)!.content as Array<{
      id?: string;
      is_error?: boolean;
      result?: string;
    }>).find((c) => c.id === 'tc_err');
    expect(tc!.result).toBe('boom');
    expect(tc!.is_error).toBe(true);
  });

  it('无主 END/RESULT 挂起后随 run 终态清空（不残留到下一 run，迟到 START 不再配对）', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'r1' }));
    // 无主 END/RESULT：挂起（不渲染）
    act(() => subscriber.onToolCallResultEvent?.({ toolCallId: 'tc_ghost', content: 'x' }));
    act(() =>
      subscriber.onToolCallEndEvent?.({
        toolCallId: 'tc_ghost',
        toolCallName: 'search',
        toolCallArgs: {},
      }),
    );
    // 终态（success）→ resetRunContext 清空挂起队列
    act(() => subscriber.onRunFinishedEvent?.({ runId: 'r1', outcome: { type: 'success' } }));
    // 下一 run：迟到 START 不应把上一 run 的挂起内容配对进来（已清空 → 无 result 残留）
    act(() => subscriber.onRunStartedEvent?.({ runId: 'r2' }));
    act(() => subscriber.onToolCallStartedEvent?.({ toolCallId: 'tc_ghost', toolCallName: 'search' }));
    const chats = result.current.chats as SemiMessage[];
    const tc = (chats.at(-1)!.content as Array<{
      type?: string;
      id?: string;
      name?: string;
      result?: string;
    }>).find((c) => c.type === 'tool_call' && c.id === 'tc_ghost');
    expect(tc).toBeDefined();
    expect(tc!.name).toBe('search');
    expect(tc!.result).toBeUndefined(); // 无上一 run 的挂起 result 残留
  });

  it('runId 守卫：过期 run 的 RUN_FINISHED 不改变本轮状态', async () => {
    const onRunFinished = vi.fn();
    const { result } = renderHook(() => useAgUiChat({ agent, onRunFinished }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'r_current' }));
    // 上一个 run 的迟到收尾（runId 不匹配当前活跃 run）→ 忽略
    act(() => subscriber.onRunFinishedEvent?.({ runId: 'r_old', outcome: { type: 'success' } }));
    expect(result.current.generating).toBe(true);
    expect(result.current.runState).toBe('running');
    expect(onRunFinished).not.toHaveBeenCalled();
  });

  it('stopGenerate 应置占位消息为 cancelled、generating=false 且调用 abortRun 并触发 onRunFinished', async () => {
    const onRunFinished = vi.fn();
    const { result } = renderHook(() => useAgUiChat({ agent, onRunFinished }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    await act(async () => {
      await result.current.stopGenerate();
    });
    expect(agent.abortRun).toHaveBeenCalled();
    expect(result.current.generating).toBe(false);
    expect(result.current.runState).toBe('cancelled');
    expect(onRunFinished).toHaveBeenCalledTimes(1);
    const chats = result.current.chats as SemiMessage[];
    expect(chats[chats.length - 1].status).toBe('cancelled');
  });

  it('防重入：generating=true 时再 sendMessage 不触发新的 runAgent', async () => {
    const { result } = renderHook(() => useAgUiChat({ agent }));
    await act(async () => {
      await result.current.sendMessage('first');
    });
    const subscriber = getCapturedSubscriber(agent);
    act(() => subscriber.onRunStartedEvent?.({ runId: 'r1' }));
    const callsBefore = vi.mocked(agent.runAgent).mock.calls.length;
    await act(async () => {
      await result.current.sendMessage('second');
    });
    expect(vi.mocked(agent.runAgent).mock.calls.length).toBe(callsBefore);
  });

  it('POST 受理失败（runAgent reject）应置占位消息 failed 并回到 error 态', async () => {
    const onError = vi.fn();
    const rejectingAgent = createMockAgent();
    vi.mocked(rejectingAgent.runAgent).mockRejectedValue(new Error('422 running'));
    const { result } = renderHook(() => useAgUiChat({ agent: rejectingAgent, onError }));
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    expect(onError).toHaveBeenCalledTimes(1);
    expect(result.current.runState).toBe('error');
    expect(result.current.generating).toBe(false);
    const chats = result.current.chats as SemiMessage[];
    expect(chats[chats.length - 1].status).toBe('failed');
  });

  it('syncedMessages（非受控）引用变化时整体替换内部 chats（终态刷新）', async () => {
    const history: SemiMessage[] = [{ id: 'm_hist', role: 'assistant', status: 'completed', content: '后端历史' }];
    const { result, rerender } = renderHook(
      ({ synced }) => useAgUiChat({ agent, syncedMessages: synced }),
      { initialProps: { synced: undefined as SemiMessage[] | undefined } },
    );
    expect(result.current.chats).toEqual([]);
    rerender({ synced: history });
    expect(result.current.chats).toEqual(history);
  });

  it('流式进行中（generating=true）syncedMessages 引用变化不替换 chats（ADRR-006 草稿惰性建会话保护）', async () => {
    const { result, rerender } = renderHook(
      ({ synced }) => useAgUiChat({ agent, syncedMessages: synced }),
      { initialProps: { synced: undefined as SemiMessage[] | undefined } },
    );
    // 草稿首条消息：乐观插入用户消息 + 助手占位（generating=true），模拟流式已开始
    await act(async () => {
      await result.current.sendMessage('hi');
    });
    const before = result.current.chats;
    expect(before?.some((m) => m.role === 'user' && m.content === 'hi')).toBe(true);
    expect(result.current.generating).toBe(true);

    // 流式过程中 store.messages 引用变化（registerConversation 重置为新的空数组）→ 应被忽略，不整体替换
    const emptyRef: SemiMessage[] = [];
    rerender({ synced: emptyRef });
    expect(result.current.chats).toBe(before);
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

  it('挂载时经 attach 挂接会话（ADR-014, 未传 conversationId → attach(null)），卸载时调用 agent.dispose()', async () => {
    const { unmount } = renderHook(() => useAgUiChat({ agent }));
    expect(agent.attach).toHaveBeenCalledTimes(1);
    expect(agent.attach).toHaveBeenCalledWith(null);
    unmount();
    expect(agent.dispose).toHaveBeenCalledTimes(1);
  });
});