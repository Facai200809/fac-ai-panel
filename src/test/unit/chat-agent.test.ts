// chat-agent.test.ts
// ChatAgent 传输层单测：mock global.fetch，验证两段式传输（GET SSE 通道 + POST 仅发送）：
// SSE 解析 / 事件分发 / 通道重连 / POST 组装 / 惰性建会话 / 草稿守卫 / 终态不重连 / 握手时序。
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ChatAgent } from '@/services/chat-agent';
import type { ChatAgentOptions } from '@/services/chat-agent';
import type { AgentSubscriber, RunAgentParameters } from '@/schemas/agent';
import type { Conversation } from '@/schemas/chat';

/** 测试用 Conversation 夹具 */
function makeConversation(id: string): Conversation {
  return {
    id,
    tenant_id: 't1',
    user_id: 'u1',
    title: `会话 ${id}`,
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

/** SSE 流控制器（测试通过 controller 推入帧 / 关闭流） */
interface SseController {
  enqueue: (chunk: string) => void;
  close: () => void;
  error: (err: unknown) => void;
}

/**
 * mock fetch 环境：GET /chat/stream 返回可控制 SSE 流；POST /chat 返回受理 JSON。
 * 返回：controllers（按 GET 顺序的流控制器）、getCalls（fetch 调用记录）。
 * autoReady=true（默认）：流 start 时自动推入订阅就绪 RAW 帧（ready 立即 resolve，测试快）；
 * autoReady=false：由测试手动 frame(controller, ev('RAW')) 控制握手时序。
 */
function mockFetchEnv(opts: { autoReady?: boolean } = {}) {
  const { autoReady = true } = opts;
  const controllers: SseController[] = [];
  const calls: Array<{ url: string; init?: RequestInit }> = [];

  const fetchMock = vi.fn().mockImplementation((input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.includes('/chat/stream')) {
      // SSE 通道：返回可控流
      let closed = false;
      const controller = new ReadableStream<Uint8Array>({
        start(c) {
          controllers.push({
            enqueue: (chunk: string) => {
              if (!closed) c.enqueue(new TextEncoder().encode(chunk));
            },
            close: () => {
              if (!closed) {
                closed = true;
                c.close();
              }
            },
            error: (err: unknown) => {
              if (!closed) {
                closed = true;
                c.error(err as Error);
              }
            },
          });
          if (autoReady) {
            c.enqueue(new TextEncoder().encode(`data: ${ev('RAW')}\n\n`));
          }
        },
        cancel() {
          closed = true;
        },
      });
      return Promise.resolve({ ok: true, body: controller } as unknown as Response);
    }
    // POST /chat 或 /chat/stop：默认受理
    const isStop = url.includes('/chat/stop');
    const body = isStop
      ? { status: 'accepted', message: '已停止' }
      : { conversationId: 'c1', jobId: 'j1', status: 'accepted', jobType: 'run' };
    return Promise.resolve({
      ok: true,
      json: () => Promise.resolve(body),
    } as unknown as Response);
  });

  vi.stubGlobal('fetch', fetchMock as unknown as typeof fetch);
  return { controllers, calls, fetchMock };
}

/** 构造默认 subscriber（记录所有回调；calls 预置空数组便于 toHaveLength(0) 断言） */
function makeSubscriber() {
  const names = [
    'onRunStartedEvent',
    'onRunFinishedEvent',
    'onRunErrorEvent',
    'onTextMessageStartedEvent',
    'onTextMessageContentEvent',
    'onTextMessageEndEvent',
    'onReasoningMessageStartedEvent',
    'onReasoningMessageContentEvent',
    'onReasoningMessageEndEvent',
    'onToolCallStartedEvent',
    'onToolCallEndEvent',
    'onToolCallResultEvent',
    'onStepStartedEvent',
    'onStepFinishedEvent',
  ] as const;
  const calls: Record<string, unknown[]> = {};
  for (const n of names) calls[n] = [];
  const sub: AgentSubscriber = {
    onRunStartedEvent: vi.fn((p) => push('onRunStartedEvent', p)),
    onRunFinishedEvent: vi.fn((p) => push('onRunFinishedEvent', p)),
    onRunErrorEvent: vi.fn((p) => push('onRunErrorEvent', p)),
    onTextMessageStartedEvent: vi.fn((p) => push('onTextMessageStartedEvent', p)),
    onTextMessageContentEvent: vi.fn((p) => push('onTextMessageContentEvent', p)),
    onTextMessageEndEvent: vi.fn((p) => push('onTextMessageEndEvent', p)),
    onReasoningMessageStartedEvent: vi.fn((p) => push('onReasoningMessageStartedEvent', p)),
    onReasoningMessageContentEvent: vi.fn((p) => push('onReasoningMessageContentEvent', p)),
    onReasoningMessageEndEvent: vi.fn((p) => push('onReasoningMessageEndEvent', p)),
    onToolCallStartedEvent: vi.fn((p) => push('onToolCallStartedEvent', p)),
    onToolCallEndEvent: vi.fn((p) => push('onToolCallEndEvent', p)),
    onToolCallResultEvent: vi.fn((p) => push('onToolCallResultEvent', p)),
    onStepStartedEvent: vi.fn((p) => push('onStepStartedEvent', p)),
    onStepFinishedEvent: vi.fn((p) => push('onStepFinishedEvent', p)),
  };
  function push(name: string, p: unknown) {
    (calls[name] ??= []).push(p);
  }
  return { sub, calls };
}

/** 推送一帧 SSE（自动补 \n\n 帧分隔） */
function frame(controller: SseController, data: string) {
  controller.enqueue(`data: ${data}\n\n`);
}

/** 标准 AG-UI 事件 JSON 字符串 */
const ev = (type: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ type, ...extra });

/** 等待微任务队列清空（纯微任务链，fake timers 下也生效；多帧流需要足够多轮） */
async function flushAsync(): Promise<void> {
  for (let i = 0; i < 200; i += 1) {
    await Promise.resolve();
  }
}

describe('ChatAgent', () => {
  let env: ReturnType<typeof mockFetchEnv>;

  beforeEach(() => {
    env = mockFetchEnv();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  function makeAgent(options: Partial<ChatAgentOptions> = {}): ChatAgent {
    return new ChatAgent({
      threadId: 'c1',
      token: 'jwt-token',
      ...options,
    });
  }

  // ════════════════ runAgent / POST 组装 ════════════════

  it('runAgent 应组装 POST /chat body（threadId / messages 映射 AguiMessage 最小结构 / resume 透传）+ Bearer 鉴权头', async () => {
    const agent = makeAgent();
    agent.setMessages([
      { id: 'u1', role: 'user', content: 'hi', name: 'extra', toolCallId: 'x' },
      { id: 'a1', role: 'assistant', content: 'reply' },
    ]);
    const { sub } = makeSubscriber();
    const accept = await agent.runAgent({ resume: [{ interruptId: 'i1', status: 'resolved', payload: '张三' }] }, sub);

    // POST 已受理（两段式下 Promise 解析于受理）
    expect(accept).toEqual({ conversationId: 'c1', jobId: 'j1', status: 'accepted', jobType: 'run' });
    const postCall = env.calls.find((c) => !c.url.includes('/chat/stream'));
    expect(postCall).toBeDefined();
    expect(postCall!.url).toContain('/chat');
    // 鉴权头显式注入（ADR-004 §7，不走 axios）
    expect(postCall!.init?.headers).toMatchObject({ Authorization: 'Bearer jwt-token' });
    const body = JSON.parse(String(postCall!.init?.body)) as {
      threadId: string;
      messages: Array<{ role: string; content: string | null }>;
      resume: unknown[];
    };
    expect(body.threadId).toBe('c1');
    // AguiMessage 最小结构：仅 role/content，剥离 id/name/toolCallId（openapi 契约）
    expect(body.messages).toEqual([
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: 'reply' },
    ]);
    // resume 透传（ADR-005）
    expect(body.resume).toHaveLength(1);
  });

  it('runAgent 应先开 GET /chat/stream 通道（收到订阅就绪首帧）后再 POST（握手时序）', async () => {
    env = mockFetchEnv({ autoReady: false });
    const agent = makeAgent();
    const { sub } = makeSubscriber();
    // 在 POST 前不发 ready → runAgent 应阻塞在握手；验证调用顺序
    const p = agent.runAgent({}, sub);
    await flushAsync();
    // 此时应已发起 GET，尚未 POST
    expect(env.calls.filter((c) => c.url.includes('/chat/stream'))).toHaveLength(1);
    expect(env.calls.some((c) => !c.url.includes('/chat/stream'))).toBe(false);
    // 收到订阅就绪 RAW 事件（首帧）→ 握手 resolve → POST 发出
    frame(env.controllers[0], ev('RAW'));
    await p;
    expect(env.calls.some((c) => !c.url.includes('/chat/stream'))).toBe(true);
  });

  it('runAgent 通道就绪超时后放行 POST（事件丢失由终态拉历史兜底）', async () => {
    env = mockFetchEnv({ autoReady: false });
    vi.useFakeTimers();
    const agent = makeAgent();
    const { sub } = makeSubscriber();
    const p = agent.runAgent({}, sub);
    // 推进超过 5s 握手超时 → 放行 POST
    await vi.advanceTimersByTimeAsync(6000);
    await p;
    expect(env.calls.some((c) => !c.url.includes('/chat/stream'))).toBe(true);
    vi.useRealTimers();
  });

  // ════════════════ 草稿态 / 惰性建会话 ════════════════

  it('草稿态（threadId=null）：runAgent 先惰性建会话 → 通道 URL 用新 id → onConversationCreated 回调', async () => {
    const conv = makeConversation('new-1');
    const createConversation = vi.fn().mockResolvedValue(conv);
    const onConversationCreated = vi.fn();
    const agent = makeAgent({ threadId: null, createConversation, onConversationCreated });
    const { sub } = makeSubscriber();

    const accept = await agent.runAgent({}, sub);

    expect(createConversation).toHaveBeenCalledTimes(1);
    expect(onConversationCreated).toHaveBeenCalledWith(conv);
    expect(agent.threadId).toBe('new-1');
    // 通道 URL 使用新会话 id
    const streamCall = env.calls.find((c) => c.url.includes('/chat/stream'));
    expect(streamCall!.url).toContain('conversation_id=new-1');
    expect(accept.conversationId).toBe('c1');
  });

  it('草稿态 connect() 不发任何 GET 请求（通道守卫：conversation_id 必填）', async () => {
    const agent = makeAgent({ threadId: null });
    agent.connect();
    await flushAsync();
    expect(env.calls.filter((c) => c.url.includes('/chat/stream'))).toHaveLength(0);
  });

  it('createConversation 未注入时 runAgent 报错（缺少会话创建能力）', async () => {
    const agent = makeAgent({ threadId: null, createConversation: undefined });
    const { sub } = makeSubscriber();
    await expect(agent.runAgent({}, sub)).rejects.toThrow('缺少会话创建能力');
  });

  it('建会话失败 → runAgent reject 且 isRunning=false（不残留活跃态）', async () => {
    const createConversation = vi.fn().mockRejectedValue(new Error('创建失败'));
    const agent = makeAgent({ threadId: null, createConversation });
    const { sub } = makeSubscriber();
    await expect(agent.runAgent({}, sub)).rejects.toThrow('创建失败');
    expect(agent.isRunning).toBe(false);
  });

  // ════════════════ POST 失败 / 超时复位 ════════════════

  it('POST 非 2xx → runAgent reject（Error）', async () => {
    const fetchMock = vi.fn().mockImplementation((input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('/chat/stream')) {
        return Promise.resolve({
          ok: true,
          body: new ReadableStream<Uint8Array>({
            start(c) {
              c.enqueue(new TextEncoder().encode(`data: ${ev('RAW')}\n\n`));
              c.close();
            },
          }),
        } as unknown as Response);
      }
      return Promise.resolve({ ok: false, status: 422 } as unknown as Response);
    });
    vi.stubGlobal('fetch', fetchMock as unknown as typeof fetch);

    const agent = makeAgent();
    const { sub } = makeSubscriber();
    await expect(agent.runAgent({}, sub)).rejects.toThrow('422');
    expect(agent.isRunning).toBe(false); // 失败复位
  });

  it('POST 超时（AbortController）→ runAgent reject 且 isRunning=false；subscriber 保留（被动订阅不中断）', async () => {
    vi.useFakeTimers();
    // POST 永不 resolve（挂起直到 abort）
    const fetchMock = vi.fn().mockImplementation((input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/chat/stream')) {
        return Promise.resolve({
          ok: true,
          body: new ReadableStream<Uint8Array>({
            start(c) {
              c.enqueue(new TextEncoder().encode(`data: ${ev('RAW')}\n\n`));
            },
          }),
        } as unknown as Response);
      }
      // POST：挂起（不 resolve），等 30s 超时 abort
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });
    });
    vi.stubGlobal('fetch', fetchMock as unknown as typeof fetch);

    const agent = makeAgent();
    const { sub } = makeSubscriber();
    const p = agent.runAgent({}, sub);
    // 预挂 catch 防止 advanceTimers 期间 reject 被计为 unhandledRejection
    const pSettled = p.catch(() => undefined);
    // 推进超过 30s POST 超时 → abort → reject
    await vi.advanceTimersByTimeAsync(31000);
    await expect(p).rejects.toThrow();
    await pSettled;
    expect(agent.isRunning).toBe(false); // 失败复位（后续 abortRun/发送守卫不误判）
    // subscriber 保留：attach 实时回显不因一次 POST 失败而中断
    expect((agent as unknown as { subscriber: unknown }).subscriber).toBe(sub);
    vi.useRealTimers();
  });

  // ════════════════ SSE 解析 ════════════════

  it('SSE 帧解析：多行 data 拼接；注释行 / id: / event: 忽略', async () => {
    const agent = makeAgent();
    const { sub, calls } = makeSubscriber();
    agent.connect();
    agent.setSubscriber(sub);
    await flushAsync();
    const c = env.controllers[0];
    frame(c, ev('RAW'));
    // 多行 data（以 \n 拼接）；注释行 / id: / event: 应被忽略
    c.enqueue('id: 1\nevent: custom\n: keepalive\ndata: {"type":"TEXT_MESSAGE_CONTENT","messageId":"m1",\ndata: "delta":"多行"}\n\n');
    await flushAsync();
    expect(calls.onTextMessageContentEvent).toHaveLength(1);
    expect(calls.onTextMessageContentEvent[0]).toEqual({ messageId: 'm1', delta: '多行' });
  });

  it('SSE 换行兼容：\\r\\n\\r\\n 帧边界与 \\r 行尾正确解析', async () => {
    const agent = makeAgent();
    const { sub, calls } = makeSubscriber();
    agent.connect();
    agent.setSubscriber(sub);
    await flushAsync();
    const c = env.controllers[0];
    frame(c, ev('RAW'));
    c.enqueue(`data: ${ev('TEXT_MESSAGE_START', { messageId: 'm1' })}\r\n\r\n`);
    c.enqueue(`data: ${ev('TEXT_MESSAGE_CONTENT', { messageId: 'm1', delta: '你好' })}\r\n\r\n`);
    await flushAsync();
    expect(calls.onTextMessageStartedEvent).toHaveLength(1);
    expect(calls.onTextMessageContentEvent).toHaveLength(1);
    expect(calls.onTextMessageContentEvent[0]).toEqual({ messageId: 'm1', delta: '你好' });
  });

  it('SSE 非 JSON 帧容错：忽略该帧不抛错，后续合法帧正常分发', async () => {
    const agent = makeAgent();
    const { sub, calls } = makeSubscriber();
    agent.connect();
    agent.setSubscriber(sub);
    await flushAsync();
    const c = env.controllers[0];
    frame(c, ev('RAW'));
    c.enqueue('data: 这不是 JSON\n\n');
    frame(c, ev('TEXT_MESSAGE_START', { messageId: 'm1' }));
    await flushAsync();
    // 脏帧被忽略，后续帧正常
    expect(calls.onTextMessageStartedEvent).toHaveLength(1);
    expect(calls.onTextMessageStartedEvent[0]).toEqual({ messageId: 'm1' });
  });

  it('订阅就绪 RAW 事件：忽略不分发，但作为 ready 信号 resolve', async () => {
    env = mockFetchEnv({ autoReady: false });
    const agent = makeAgent();
    const { sub, calls } = makeSubscriber();
    agent.connect();
    await flushAsync();
    frame(env.controllers[0], ev('RAW'));
    await flushAsync();
    // RAW 事件不分发（默认分支忽略）
    expect(calls.onRunStartedEvent).toHaveLength(0);
    expect(calls.onTextMessageStartedEvent).toHaveLength(0);
    // 但 ready 已 resolve：后续 runAgent 直接放行 POST
    const p = agent.runAgent({}, sub);
    await flushAsync();
    expect(env.calls.some((c) => !c.url.includes('/chat/stream'))).toBe(true);
    await p;
  });

  // ════════════════ 事件分发 ════════════════

  it('事件分发：各类型归一化到 subscriber 对应回调（字段 typeof 守卫）', async () => {
    const agent = makeAgent();
    const { sub, calls } = makeSubscriber();
    agent.connect();
    agent.setSubscriber(sub);
    await flushAsync();
    const c = env.controllers[0];
    frame(c, ev('RAW'));
    frame(c, ev('RUN_STARTED', { runId: 'r1' }));
    frame(c, ev('TEXT_MESSAGE_START', { messageId: 'm1' }));
    frame(c, ev('TEXT_MESSAGE_CONTENT', { messageId: 'm1', delta: '你' }));
    frame(c, ev('TEXT_MESSAGE_END', { messageId: 'm1', textMessageBuffer: '你好' }));
    frame(c, ev('REASONING_MESSAGE_START', { messageId: 'r-m1' }));
    frame(c, ev('REASONING_MESSAGE_CONTENT', { messageId: 'r-m1', delta: '想' }));
    frame(c, ev('REASONING_MESSAGE_END', { messageId: 'r-m1' }));
    frame(c, ev('TOOL_CALL_START', { toolCallId: 'tc1', toolCallName: 'search' }));
    frame(c, ev('TOOL_CALL_ARGS', { toolCallId: 'tc1', delta: '{"q":' }));
    frame(c, ev('TOOL_CALL_ARGS', { toolCallId: 'tc1', delta: '"a"}' }));
    frame(c, ev('TOOL_CALL_END', { toolCallId: 'tc1' }));
    frame(c, ev('TOOL_CALL_RESULT', { toolCallId: 'tc1', content: 'ok' }));
    frame(c, ev('STEP_STARTED', { stepName: 'step-1' }));
    frame(c, ev('STEP_FINISHED', { stepName: 'step-1' }));
    frame(c, ev('RUN_FINISHED', { runId: 'r1', outcome: { type: 'success' } }));
    await flushAsync();

    expect(calls.onRunStartedEvent[0]).toEqual({ runId: 'r1' });
    expect(calls.onTextMessageStartedEvent[0]).toEqual({ messageId: 'm1' });
    expect(calls.onTextMessageContentEvent[0]).toEqual({ messageId: 'm1', delta: '你' });
    // END 携带 textMessageBuffer → 透传兜底
    expect(calls.onTextMessageEndEvent[0]).toEqual({ messageId: 'm1', textMessageBuffer: '你好' });
    expect(calls.onReasoningMessageStartedEvent[0]).toEqual({ messageId: 'r-m1' });
    expect(calls.onReasoningMessageContentEvent[0]).toEqual({ messageId: 'r-m1', delta: '想' });
    // 无 reasoningMessageBuffer → 省略
    expect(calls.onReasoningMessageEndEvent[0]).toEqual({ messageId: 'r-m1' });
    expect(calls.onToolCallStartedEvent[0]).toEqual({ toolCallId: 'tc1', toolCallName: 'search' });
    // TOOL_CALL_ARGS 不向 hook 分发（agent 层累积），END 时补全 name + JSON.parse(args)
    expect(calls.onToolCallEndEvent[0]).toEqual({ toolCallId: 'tc1', toolCallName: 'search', toolCallArgs: { q: 'a' } });
    expect(calls.onToolCallResultEvent[0]).toEqual({ toolCallId: 'tc1', content: 'ok' });
    expect(calls.onStepStartedEvent[0]).toEqual({ stepName: 'step-1' });
    expect(calls.onStepFinishedEvent[0]).toEqual({ stepName: 'step-1' });
    expect(calls.onRunFinishedEvent[0]).toMatchObject({ runId: 'r1', outcome: { type: 'success' } });
  });

  it('TOOL_CALL_ARGS 解析失败/空串 → toolCallArgs 兜底 {}（不抛错不打断分发）', async () => {
    const agent = makeAgent();
    const { sub, calls } = makeSubscriber();
    agent.connect();
    agent.setSubscriber(sub);
    await flushAsync();
    const c = env.controllers[0];
    frame(c, ev('RAW'));
    frame(c, ev('TOOL_CALL_START', { toolCallId: 'tc1', toolCallName: 'search' }));
    frame(c, ev('TOOL_CALL_ARGS', { toolCallId: 'tc1', delta: 'not-json' }));
    frame(c, ev('TOOL_CALL_END', { toolCallId: 'tc1' }));
    await flushAsync();
    expect(calls.onToolCallEndEvent[0]).toEqual({ toolCallId: 'tc1', toolCallName: 'search', toolCallArgs: {} });
  });

  it('孤儿 TOOL_CALL_END（未收到过 START）→ 丢弃不分发', async () => {
    const agent = makeAgent();
    const { sub, calls } = makeSubscriber();
    agent.connect();
    agent.setSubscriber(sub);
    await flushAsync();
    const c = env.controllers[0];
    frame(c, ev('RAW'));
    frame(c, ev('TOOL_CALL_END', { toolCallId: 'tc-orphan' }));
    await flushAsync();
    expect(calls.onToolCallEndEvent).toHaveLength(0);
  });

  it('STEP_STARTED/FINISHED 仅分发 stepName（协议无 stepId，不读 raw.stepId）', async () => {
    const agent = makeAgent();
    const { sub, calls } = makeSubscriber();
    agent.connect();
    agent.setSubscriber(sub);
    await flushAsync();
    const c = env.controllers[0];
    frame(c, ev('RAW'));
    // 后端若附带 stepId（passthrough），前端不读不传
    frame(c, ev('STEP_STARTED', { stepName: 's1', stepId: 'sid-1' }));
    frame(c, ev('STEP_FINISHED', { stepName: 's1', stepId: 'sid-1' }));
    await flushAsync();
    expect(calls.onStepStartedEvent[0]).toEqual({ stepName: 's1' });
    expect(calls.onStepFinishedEvent[0]).toEqual({ stepName: 's1' });
  });

  it('RUN_ERROR 无 runId → payload 省略 runId（不报错）', async () => {
    const agent = makeAgent();
    const { sub, calls } = makeSubscriber();
    agent.connect();
    agent.setSubscriber(sub);
    await flushAsync();
    const c = env.controllers[0];
    frame(c, ev('RAW'));
    frame(c, ev('RUN_ERROR', { message: 'boom' }));
    await flushAsync();
    expect(calls.onRunErrorEvent).toHaveLength(1);
    expect(calls.onRunErrorEvent[0]).toEqual({ message: 'boom' }); // runId 省略
  });

  it('setSubscriber 被动订阅：仅 connect + setSubscriber（无 runAgent）时事件分发到 sub；setSubscriber(null) 后丢弃', async () => {
    const agent = makeAgent();
    const { sub, calls } = makeSubscriber();
    agent.connect();
    agent.setSubscriber(sub);
    await flushAsync();
    const c = env.controllers[0];
    frame(c, ev('RAW'));
    frame(c, ev('TEXT_MESSAGE_START', { messageId: 'm1' }));
    frame(c, ev('TEXT_MESSAGE_CONTENT', { messageId: 'm1', delta: '实时回显' }));
    await flushAsync();
    // attach 阶段实时回显：事件不再整体丢弃
    expect(calls.onTextMessageStartedEvent).toHaveLength(1);
    expect(calls.onTextMessageContentEvent).toHaveLength(1);

    // 清空 subscriber（abortRun/dispose 语义）→ 事件丢弃
    agent.setSubscriber(null);
    frame(c, ev('TEXT_MESSAGE_CONTENT', { messageId: 'm1', delta: '丢弃' }));
    await flushAsync();
    expect(calls.onTextMessageContentEvent).toHaveLength(1);
  });

  it('无 subscriber 时通道事件全部丢弃（不抛错）', async () => {
    const agent = makeAgent();
    agent.connect(); // 无 subscriber
    await flushAsync();
    const c = env.controllers[0];
    frame(c, ev('RAW'));
    frame(c, ev('TEXT_MESSAGE_START', { messageId: 'm1' }));
    frame(c, ev('RUN_FINISHED', { runId: 'r1', outcome: { type: 'success' } }));
    await flushAsync();
    // 不抛错；终态标记仍记录（见「终态先于订阅者守卫」用例）
    expect(agent.isRunning).toBe(false);
  });

  // ════════════════ 终态 / 重连判定 ════════════════

  it('RUN_FINISHED → isRunning=false 且 terminalReceived=true', async () => {
    const agent = makeAgent();
    const { sub } = makeSubscriber();
    agent.connect();
    agent.setSubscriber(sub);
    await flushAsync();
    const c = env.controllers[0];
    frame(c, ev('RAW'));
    frame(c, ev('RUN_STARTED', { runId: 'r1' }));
    frame(c, ev('RUN_FINISHED', { runId: 'r1', outcome: { type: 'success' } }));
    await flushAsync();
    expect(agent.isRunning).toBe(false);
    const channel = (agent as unknown as { channel: { terminalReceived: boolean } }).channel;
    expect(channel.terminalReceived).toBe(true);
  });

  it('终态后不重连：收到 RUN_FINISHED 后流 EOF → 不发起新 GET', async () => {
    vi.useFakeTimers();
    const agent = makeAgent();
    const { sub } = makeSubscriber();
    agent.connect();
    agent.setSubscriber(sub);
    await flushAsync();
    const c = env.controllers[0];
    frame(c, ev('RAW'));
    frame(c, ev('RUN_STARTED', { runId: 'r1' }));
    frame(c, ev('RUN_FINISHED', { runId: 'r1', outcome: { type: 'success' } }));
    c.close(); // 后端按契约关流
    await flushAsync(); // 让 EOF 微任务链跑完（handleStreamEnd 判定）
    await vi.advanceTimersByTimeAsync(20000); // 超过退避上限
    expect(env.calls.filter((c2) => c2.url.includes('/chat/stream'))).toHaveLength(1);
    vi.useRealTimers();
  });

  it('终态先于订阅者守卫处理：无 subscriber 时 RUN_FINISHED/RUN_ERROR 仍记录 terminalReceived（EOF 不重连）', async () => {
    vi.useFakeTimers();
    const agent = makeAgent();
    agent.connect(); // 无 subscriber（abortRun 后场景）
    await flushAsync();
    const c = env.controllers[0];
    frame(c, ev('RAW'));
    frame(c, ev('RUN_FINISHED', { runId: 'r1', outcome: { type: 'success' } }));
    await flushAsync();
    const channel = (agent as unknown as { channel: { terminalReceived: boolean } }).channel;
    expect(channel.terminalReceived).toBe(true);
    c.close();
    await flushAsync();
    await vi.advanceTimersByTimeAsync(20000);
    expect(env.calls.filter((c2) => c2.url.includes('/chat/stream'))).toHaveLength(1); // 不重连
    vi.useRealTimers();
  });

  it('attach 无 run 进行证据（isRunning=false）EOF → 不重连（防死循环）', async () => {
    vi.useFakeTimers();
    const agent = makeAgent();
    const { sub } = makeSubscriber();
    agent.connect();
    agent.setSubscriber(sub);
    await flushAsync();
    const c = env.controllers[0];
    frame(c, ev('RAW')); // 仅订阅就绪，无 STARTED 类事件 → isRunning 保持 false
    c.close();
    await flushAsync();
    await vi.advanceTimersByTimeAsync(20000);
    expect(env.calls.filter((c2) => c2.url.includes('/chat/stream'))).toHaveLength(1);
    vi.useRealTimers();
  });

  it('attach 实时回显期间断线重连：收到 RUN_STARTED（isRunning=true）后 EOF → 指数退避重开 GET', async () => {
    vi.useFakeTimers();
    const agent = makeAgent();
    const { sub } = makeSubscriber();
    agent.connect();
    agent.setSubscriber(sub);
    await flushAsync();
    const c = env.controllers[0];
    frame(c, ev('RAW'));
    frame(c, ev('RUN_STARTED', { runId: 'r1' })); // isRunning=true（attach 到进行中 run）
    c.close(); // 断线
    await flushAsync(); // 让 EOF 微任务链跑完（scheduleReconnect 排程）
    // 退避 1s 后重开
    await vi.advanceTimersByTimeAsync(1500);
    expect(env.calls.filter((c2) => c2.url.includes('/chat/stream'))).toHaveLength(2);
    vi.useRealTimers();
  });

  it('异常断开重连：未到终态时 EOF → 指数退避重开 GET；disposed 后不再重连', async () => {
    vi.useFakeTimers();
    const agent = makeAgent();
    const { sub } = makeSubscriber();
    agent.connect();
    agent.setSubscriber(sub);
    await flushAsync();
    const c = env.controllers[0];
    frame(c, ev('RAW'));
    frame(c, ev('RUN_STARTED', { runId: 'r1' }));
    c.close();
    await flushAsync();
    await vi.advanceTimersByTimeAsync(1500);
    expect(env.calls.filter((c2) => c2.url.includes('/chat/stream'))).toHaveLength(2);
    // dispose 后不再重连
    agent.dispose();
    const c2 = env.controllers[1];
    c2.close();
    await vi.advanceTimersByTimeAsync(20000);
    expect(env.calls.filter((c3) => c3.url.includes('/chat/stream'))).toHaveLength(2);
    vi.useRealTimers();
  });

  it('死通道重开（closed 判定）：通道 EOF 后（closed=true）再次 runAgent → ensureChannel 重开新 GET', async () => {
    const agent = makeAgent();
    const { sub } = makeSubscriber();
    agent.connect();
    await flushAsync();
    const c = env.controllers[0];
    frame(c, ev('RAW'));
    c.close(); // EOF → closed=true
    await flushAsync();
    // 再次 runAgent：ensureChannel 检测到 closed → 重开新 GET（不在死通道上直接 POST）
    const p = agent.runAgent({}, sub);
    await flushAsync();
    expect(env.calls.filter((c2) => c2.url.includes('/chat/stream'))).toHaveLength(2);
    frame(env.controllers[1], ev('RAW')); // 新通道就绪
    await p;
    expect(env.calls.some((c2) => !c2.url.includes('/chat/stream'))).toBe(true);
  });

  it('abortRun 后 EOF 不重连（subscriber 已清空）', async () => {
    vi.useFakeTimers();
    const agent = makeAgent();
    const { sub } = makeSubscriber();
    agent.connect();
    agent.setSubscriber(sub);
    await flushAsync();
    const c = env.controllers[0];
    frame(c, ev('RAW'));
    frame(c, ev('RUN_STARTED', { runId: 'r1' }));
    await agent.abortRun(); // 清 subscriber
    c.close();
    await flushAsync();
    await vi.advanceTimersByTimeAsync(20000);
    expect(env.calls.filter((c2) => c2.url.includes('/chat/stream'))).toHaveLength(1);
    vi.useRealTimers();
  });

  // ════════════════ abortRun ════════════════

  it('abortRun：POST /chat/stop（body=threadId）+ 清 subscriber（后续事件丢弃）+ 返回 ChatStopResponse', async () => {
    const agent = makeAgent();
    const { sub, calls } = makeSubscriber();
    agent.connect();
    agent.setSubscriber(sub);
    await flushAsync();
    const c = env.controllers[0];
    frame(c, ev('RAW'));
    const resp = await agent.abortRun();
    expect(resp).toEqual({ status: 'accepted', message: '已停止' });
    const stopCall = env.calls.find((x) => x.url.includes('/chat/stop'));
    expect(stopCall).toBeDefined();
    expect(JSON.parse(String(stopCall!.init?.body))).toEqual({ threadId: 'c1' });
    // 停止后事件丢弃（subscriber 清空）
    frame(c, ev('TEXT_MESSAGE_START', { messageId: 'm1' }));
    await flushAsync();
    expect(calls.onTextMessageStartedEvent).toHaveLength(0);
  });

  it('abortRun 草稿态（threadId=null）→ 直接返回 noop 不发请求', async () => {
    const agent = makeAgent({ threadId: null });
    const resp = await agent.abortRun();
    expect(resp).toEqual({ status: 'noop', message: '无运行中的 run' });
    expect(env.calls.some((c) => c.url.includes('/chat/stop'))).toBe(false);
  });

  it('abortRun 请求失败（非 2xx）→ 静默归一为 noop 不 reject', async () => {
    const fetchMock = vi.fn().mockImplementation((input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('/chat/stream')) {
        return Promise.resolve({
          ok: true,
          body: new ReadableStream<Uint8Array>({
            start(c) {
              c.enqueue(new TextEncoder().encode(`data: ${ev('RAW')}\n\n`));
              c.close();
            },
          }),
        } as unknown as Response);
      }
      if (url.includes('/chat/stop')) {
        return Promise.resolve({ ok: false, status: 500 } as unknown as Response);
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) } as unknown as Response);
    });
    vi.stubGlobal('fetch', fetchMock as unknown as typeof fetch);
    const agent = makeAgent();
    const resp = await agent.abortRun();
    expect(resp).toEqual({ status: 'noop', message: '停止请求失败' });
  });

  it('abortRun 响应 status=waiting_hint 应透传（hook 据此保持 waiting 态）', async () => {
    const fetchMock = vi.fn().mockImplementation((input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('/chat/stream')) {
        return Promise.resolve({
          ok: true,
          body: new ReadableStream<Uint8Array>({
            start(c) {
              c.enqueue(new TextEncoder().encode(`data: ${ev('RAW')}\n\n`));
              c.close();
            },
          }),
        } as unknown as Response);
      }
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ status: 'waiting_hint', message: '挂起中，请走 resume' }),
      } as unknown as Response);
    });
    vi.stubGlobal('fetch', fetchMock as unknown as typeof fetch);
    const agent = makeAgent();
    const resp = await agent.abortRun();
    expect(resp).toEqual({ status: 'waiting_hint', message: '挂起中，请走 resume' });
  });

  // ════════════════ 其他 ════════════════

  it('connect 幂等：已开通道时重复 connect 不重复发起 GET', async () => {
    const agent = makeAgent();
    agent.connect();
    agent.connect();
    await flushAsync();
    expect(env.calls.filter((c) => c.url.includes('/chat/stream'))).toHaveLength(1);
  });

  it('dispose：关通道 + 清订阅者，不 POST stop', async () => {
    const agent = makeAgent();
    const { sub, calls } = makeSubscriber();
    agent.connect();
    agent.setSubscriber(sub);
    await flushAsync();
    agent.dispose();
    expect(env.calls.some((c) => c.url.includes('/chat/stop'))).toBe(false);
    expect((agent as unknown as { channel: unknown }).channel).toBeNull();
    expect((agent as unknown as { subscriber: unknown }).subscriber).toBeNull();
    expect(calls.onRunStartedEvent).toHaveLength(0);
  });

  it('RUN_STARTED / 消息级 STARTED 事件置位 isRunning（attach 场景 run 进行证据）', async () => {
    const agent = makeAgent();
    const { sub } = makeSubscriber();
    agent.connect();
    agent.setSubscriber(sub);
    await flushAsync();
    const c = env.controllers[0];
    frame(c, ev('RAW'));
    // 仅消息级 STARTED（RUN_STARTED 已丢，后端不补发）→ 也证明 run 活跃
    frame(c, ev('TEXT_MESSAGE_START', { messageId: 'm1' }));
    await flushAsync();
    expect(agent.isRunning).toBe(true);
  });

  it('runId 透传：runParameters.runId / parentRunId 作为 hint 进 POST body', async () => {
    const agent = makeAgent();
    const { sub } = makeSubscriber();
    const params: RunAgentParameters = { runId: 'hint-1', parentRunId: 'parent-1' };
    await agent.runAgent(params, sub);
    const postCall = env.calls.find((c) => !c.url.includes('/chat/stream'));
    const body = JSON.parse(String(postCall!.init?.body)) as Record<string, unknown>;
    expect(body.runId).toBe('hint-1');
    expect(body.parentRunId).toBe('parent-1');
  });

  it('agent.messages 元素缺 content 时映射 content=null（AguiMessage 可空）', async () => {
    const agent = makeAgent();
    agent.setMessages([{ id: 't1', role: 'tool', name: 'search', toolCallId: 'tc1' }]);
    const { sub } = makeSubscriber();
    await agent.runAgent({}, sub);
    const postCall = env.calls.find((c) => !c.url.includes('/chat/stream'));
    const body = JSON.parse(String(postCall!.init?.body)) as { messages: unknown[] };
    expect(body.messages).toEqual([{ role: 'tool', content: null }]);
  });
});
