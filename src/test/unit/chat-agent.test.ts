// ChatAgent 传输层单测（两段式：GET /chat/stream SSE 通道 + POST /chat 仅发送，ADR-006）。
// mock global.fetch：按 URL 路由到 流响应(body 为 ReadableStream)/受理响应/停止响应/异常响应。
import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from 'vitest';
import { ChatAgent } from '@/services/chat-agent';
import type { AgentSubscriber, AgentMessage } from '@/schemas/agent';
import type { Conversation } from '@/schemas/chat';

/** 构造符合 Conversation schema 的会话夹具 */
function makeConversation(id: string): Conversation {
  return {
    id,
    tenant_id: 't1',
    user_id: 'u1',
    title: '新会话',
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

/** 构造全 spy 的 subscriber */
function makeSubscriber(): AgentSubscriber {
  return {
    onRunStartedEvent: vi.fn(),
    onRunFinishedEvent: vi.fn(),
    onRunErrorEvent: vi.fn(),
    onTextMessageStartedEvent: vi.fn(),
    onTextMessageContentEvent: vi.fn(),
    onTextMessageEndEvent: vi.fn(),
    onReasoningMessageStartedEvent: vi.fn(),
    onReasoningMessageContentEvent: vi.fn(),
    onReasoningMessageEndEvent: vi.fn(),
    onToolCallStartedEvent: vi.fn(),
    onToolCallArgsEvent: vi.fn(),
    onToolCallEndEvent: vi.fn(),
    onToolCallResultEvent: vi.fn(),
    onStepStartedEvent: vi.fn(),
    onStepFinishedEvent: vi.fn(),
    onArtifactUpdatedEvent: vi.fn(),
  };
}

/** 按 GET 调用顺序播放的 SSE 帧载荷 */
let frames: string[];
/** 记录 fetch URL 的类型（GET/POST/STOP）以便断言顺序 */
let order: string[];
let fetchMock: MockInstance;

/** 包装为 SSE 流响应：body 为可读流，立即送出 chunk 后 close */
function makeStreamResponse(chunk: string): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      if (chunk) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

/** 通用受理响应（POST /chat） */
function makeAcceptResponse(): Response {
  return new Response(
    JSON.stringify({ conversationId: 'c1', jobId: 'j1', status: 'accepted', jobType: 'run' }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

/** 让被隔离的流内 read-loop（void promise）跑完并完成分发 */
const flush = () => new Promise<void>((r) => setTimeout(r, 10));

/** GET 调用总数 */
const getCalls = () => order.filter((o) => o === 'GET').length;

/** 取命中 URL 的调用；suffix 为 'chat' 收尾 POST /chat、'stream' 含 /chat/stream */
function callOf(suffix: 'chat' | 'stream') {
  if (suffix === 'stream') return fetchMock.mock.calls.find((c) => String(c[0]).includes('/chat/stream'));
  return fetchMock.mock.calls.find((c) => String(c[0]).endsWith('/chat'));
}

describe('ChatAgent 传输层', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    fetchMock = globalThis.fetch as unknown as MockInstance;
    frames = [];
    order = [];
    fetchMock.mockImplementation(async (input: RequestInfo | URL): Promise<Response> => {
      const u = typeof input === 'string' ? input : String(input);
      order.push(u.includes('/chat/stream') ? 'GET' : u.endsWith('/chat/stop') ? 'STOP' : 'POST');
      if (u.includes('/chat/stream')) return makeStreamResponse(frames.shift() ?? '');
      if (u.endsWith('/chat')) return makeAcceptResponse();
      if (u.endsWith('/chat/stop')) {
        return new Response(JSON.stringify({ status: 'noop', message: '' }), { status: 200 });
      }
      return new Response('', { status: 404 });
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('草稿挂载 connect 为 no-op（threadId=null 零网络请求）', () => {
    const agent = new ChatAgent({ threadId: null, token: 'tok' });
    agent.connect();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(agent.threadId).toBeNull();
  });

  it('草稿态惰性建会话：回调回填 → 通道 URL 用新 id → onConversationCreated；缺省注入则报错', async () => {
    const created = makeConversation('c-new');
    const createdSpy = vi.fn();
    const agent = new ChatAgent({
      threadId: null,
      token: 'tok',
      createConversation: vi.fn(async () => created),
      onConversationCreated: createdSpy,
    });

    agent.connect(); // 草稿 no-op
    expect(fetchMock).not.toHaveBeenCalled();

    await agent.runAgent({}, makeSubscriber());

    expect(agent.threadId).toBe('c-new');
    expect(createdSpy).toHaveBeenCalledWith(created);
    expect(order).toEqual(['GET', 'POST']);
    expect(String(callOf('stream')?.[0])).toContain('conversation_id=c-new');

    // 反向：未注入 createConversation 时草稿 send 报错
    fetchMock.mockClear();
    const noAgent = new ChatAgent({ threadId: null, token: 'tok' });
    await expect(noAgent.runAgent({}, makeSubscriber())).rejects.toThrow('ChatAgent 缺少会话创建能力');
  });

  it('runAgent 先开通道再 POST，POST body 透传 threadId/messages/runId + Bearer 头', async () => {
    const agent = new ChatAgent({ threadId: 'c1', token: 'tok' });
    agent.messages = [{ id: 'm1', role: 'user', content: 'hi' } as AgentMessage];
    agent.addMessage({ id: 'm2', role: 'assistant', content: 'ok' } as AgentMessage);

    const resp = await agent.runAgent({ runId: 'run-9' }, makeSubscriber());

    expect(resp).toEqual({ conversationId: 'c1', jobId: 'j1', status: 'accepted', jobType: 'run' });
    expect(order).toEqual(['GET', 'POST']);
    const init = callOf('chat')?.[1] as RequestInit;
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    const body = JSON.parse(init.body as string);
    expect(body.threadId).toBe('c1');
    expect(body.messages).toEqual([
      { id: 'm1', role: 'user', content: 'hi' },
      { id: 'm2', role: 'assistant', content: 'ok' },
    ]);
    expect(body.runId).toBe('run-9');
  });

  it('POST 非 2xx → runAgent reject（Error），isRunning 复位由事件承载（此处不置 false 也没关系）', async () => {
    fetchMock.mockClear();
    fetchMock.mockImplementation(async (input: RequestInfo | URL): Promise<Response> => {
      if (String(input).includes('/chat/stream')) return makeStreamResponse('');
      order.push('POST');
      return new Response('', { status: 503 });
    });
    const agent = new ChatAgent({ threadId: 'c1', token: 'tok' });

    await expect(agent.runAgent({}, makeSubscriber())).rejects.toThrow('/chat 发送失败 503');
  });

  it('SSE 帧解析与事件分发：RUN_STARTED / TEXT_MESSAGE_* / TOOL_CALL_* / RUN_FINISHED', async () => {
    const agent = new ChatAgent({ threadId: 'c1', token: 'tok' });
    const sub = makeSubscriber();
    // data: 多行拼接 + 夹带注释行(: keepalive)/id:/event: 命名字段均不影响解析（parseSseFrame 只取 data: 行）
    frames.push(
      ': keepalive\n' +
        'event: partial\n' +
        'id: e0\n' +
        'data: {"type":"RUN_STARTED","runId":"r1"}\n\n' +
        'data: {"type":"TEXT_MESSAGE_START","messageId":"m1"}\n\n' +
        'data: {"type":"TEXT_MESSAGE_CONTENT","messageId":"m1","delta":"你"}\n\n' +
        'data: {"type":"TEXT_MESSAGE_CONTENT","messageId":"m1","delta":"好"}\n\n' +
        'data: {"type":"TEXT_MESSAGE_END","messageId":"m1"}\n\n' +
        'data: {"type":"TOOL_CALL_START","toolCallId":"t1","toolCallName":"search"}\n\n' +
        'data: {"type":"TOOL_CALL_END","toolCallId":"t1","toolCallName":"search","toolCallArgs":{"q":"x"}}\n\n' +
        'data: {"type":"TOOL_CALL_RESULT","toolCallId":"t1","content":"ok","isError":false}\n\n' +
        'data: {"type":"RUN_FINISHED","runId":"r1"}\n\n',
    );

    await agent.runAgent({}, sub);
    await flush();

    expect(sub.onRunStartedEvent).toHaveBeenCalledWith({ runId: 'r1' });
    expect(sub.onTextMessageStartedEvent).toHaveBeenCalledWith({ messageId: 'm1' });
    expect(sub.onTextMessageContentEvent).toHaveBeenCalledTimes(2);
    expect(sub.onTextMessageEndEvent).toHaveBeenCalledWith({ messageId: 'm1' });
    expect(sub.onToolCallStartedEvent).toHaveBeenCalledWith({ toolCallId: 't1', toolCallName: 'search' });
    expect(sub.onToolCallEndEvent).toHaveBeenCalledWith({ toolCallId: 't1', toolCallName: 'search', toolCallArgs: { q: 'x' } });
    expect(sub.onToolCallResultEvent).toHaveBeenCalledWith({ toolCallId: 't1', content: 'ok', isError: false });
    expect(sub.onRunFinishedEvent).toHaveBeenCalledWith({ runId: 'r1', outcome: { type: 'success' } });
    expect(agent.isRunning).toBe(false);
  });

  it('TOOL_CALL_ARGS 增量只转发 delta，不拼接不解析（拼接归 hook，ADR-016 决策 2）', async () => {
    const agent = new ChatAgent({ threadId: 'c1', token: 'tok' });
    const sub = makeSubscriber();
    frames.push(
      'data: {"type":"TOOL_CALL_START","toolCallId":"t1","toolCallName":"search"}\n\n' +
        'data: {"type":"TOOL_CALL_ARGS","toolCallId":"t1","delta":"{\\"q\\":"}\n\n' +
        'data: {"type":"TOOL_CALL_ARGS","toolCallId":"t1","delta":"\\"x\\"}"}\n\n',
    );

    await agent.runAgent({}, sub);
    await flush();

    expect(sub.onToolCallStartedEvent).toHaveBeenCalledWith({ toolCallId: 't1', toolCallName: 'search' });
    // 逐片原样透传，本层不做 string 累加
    expect(sub.onToolCallArgsEvent).toHaveBeenNthCalledWith(1, { toolCallId: 't1', delta: '{"q":' });
    expect(sub.onToolCallArgsEvent).toHaveBeenNthCalledWith(2, { toolCallId: 't1', delta: '"x"}' });
  });

  it('TOOL_CALL_ARGS 缺 toolCallId 或 delta 时静默忽略不抛错', async () => {
    const agent = new ChatAgent({ threadId: 'c1', token: 'tok' });
    const sub = makeSubscriber();
    frames.push(
      'data: {"type":"TOOL_CALL_ARGS","delta":"{\\"q\\":"}\n\n' +
        'data: {"type":"TOOL_CALL_ARGS","toolCallId":"t1"}\n\n',
    );

    await agent.runAgent({}, sub);
    await flush();

    expect(sub.onToolCallArgsEvent).not.toHaveBeenCalled();
  });

  it('TOOL_CALL_END 入参归一化：对象原样 / JSON 字符串解析 / 数组与非法值落空对象', async () => {
    const agent = new ChatAgent({ threadId: 'c1', token: 'tok' });
    const sub = makeSubscriber();
    frames.push(
      'data: {"type":"TOOL_CALL_END","toolCallId":"t1","toolCallName":"a","toolCallArgs":{"q":"x"}}\n\n' +
        'data: {"type":"TOOL_CALL_END","toolCallId":"t2","toolCallName":"b","toolCallArgs":"{\\"q\\":\\"y\\"}"}\n\n' +
        'data: {"type":"TOOL_CALL_END","toolCallId":"t3","toolCallName":"c","toolCallArgs":[1,2]}\n\n' +
        'data: {"type":"TOOL_CALL_END","toolCallId":"t4","toolCallName":"d","toolCallArgs":"not-a-json"}\n\n' +
        'data: {"type":"TOOL_CALL_END","toolCallId":"t5","toolCallName":"e"}\n\n',
    );

    await agent.runAgent({}, sub);
    await flush();

    expect(sub.onToolCallEndEvent).toHaveBeenNthCalledWith(1, {
      toolCallId: 't1',
      toolCallName: 'a',
      toolCallArgs: { q: 'x' },
    });
    // JSON 字符串形态 → 解析为对象（后端可能以字符串下发完整 args）
    expect(sub.onToolCallEndEvent).toHaveBeenNthCalledWith(2, {
      toolCallId: 't2',
      toolCallName: 'b',
      toolCallArgs: { q: 'y' },
    });
    // 数组 / 非法 JSON / 缺失 → 空对象，且不抛错中断流
    expect(sub.onToolCallEndEvent).toHaveBeenNthCalledWith(3, { toolCallId: 't3', toolCallName: 'c', toolCallArgs: {} });
    expect(sub.onToolCallEndEvent).toHaveBeenNthCalledWith(4, { toolCallId: 't4', toolCallName: 'd', toolCallArgs: {} });
    expect(sub.onToolCallEndEvent).toHaveBeenNthCalledWith(5, { toolCallId: 't5', toolCallName: 'e', toolCallArgs: {} });
  });

  it('artifact-updated 事件归一化为 Artifact 条目（字段类型收窄），path 缺失/非法时忽略', async () => {
    const agent = new ChatAgent({ threadId: 'c1', token: 'tok' });
    const sub = makeSubscriber();
    frames.push(
      'data: {"type":"artifact-updated","path":"snake.html","size":"11.0K","suffix":"html"}\n\n' +
        'data: {"type":"artifact-updated","path":"data.json","size":"2B"}\n\n' +
        'data: {"type":"artifact-updated"}\n\n' + // path 缺失 → 忽略
        'data: {"type":"artifact-updated","path":""}\n\n', // path 空串 → 忽略
    );

    await agent.runAgent({}, sub);
    await flush();

    expect(sub.onArtifactUpdatedEvent).toHaveBeenCalledTimes(2);
    expect(sub.onArtifactUpdatedEvent).toHaveBeenNthCalledWith(1, {
      artifact: { path: 'snake.html', size: '11.0K', suffix: 'html' },
    });
    expect(sub.onArtifactUpdatedEvent).toHaveBeenNthCalledWith(2, {
      artifact: { path: 'data.json', size: '2B' },
    });
  });

  it('RUN_ERROR 与带 interrupts 的 RUN_FINISHED 归一化', async () => {
    const agent = new ChatAgent({ threadId: 'c1', token: 'tok' });
    const sub = makeSubscriber();
    frames.push(
      'data: {"type":"RUN_STARTED","runId":"r1"}\n\n' +
        'data: {"type":"RUN_FINISHED","runId":"r1","interrupts":[{"id":"i1","reason":"ask_user","message":"请确认","metadata":{"k":1}}]}\n\n' +
        'data: {"type":"RUN_ERROR","runId":"r2","message":"boom"}\n\n',
    );

    await agent.runAgent({}, sub);
    await flush();

    expect(sub.onRunFinishedEvent).toHaveBeenCalledWith({
      runId: 'r1',
      outcome: { type: 'interrupt', interrupts: [{ id: 'i1', reason: 'ask_user', message: '请确认', metadata: { k: 1 } }] },
    });
    expect(sub.onRunErrorEvent).toHaveBeenCalledWith({ runId: 'r2', message: 'boom' });
    expect(agent.isRunning).toBe(false);
  });

  it('RUN_ERROR 不带 runId（run 启动即失败，如模型不合法）仍上抛 onRunErrorEvent', async () => {
    const agent = new ChatAgent({ threadId: 'c1', token: 'tok' });
    const sub = makeSubscriber();
    frames.push(
      'data: {"type":"RUN_ERROR","message":"unsupported model","sequence":2,"sessionId":"s1","turn":0}\n\n',
    );

    await agent.runAgent({}, sub);
    await flush();

    expect(sub.onRunErrorEvent).toHaveBeenCalledWith({ runId: undefined, message: 'unsupported model' });
    expect(agent.isRunning).toBe(false);
  });

  it('非法 JSON / RUN_FINISHED 不带 runId / 未知事件类型均静默忽略不抛错', async () => {
    const agent = new ChatAgent({ threadId: 'c1', token: 'tok' });
    const sub = makeSubscriber();
    frames.push(
      'data: not-a-json\n\n' +
        'data: {"type":"RUN_FINISHED"}\n\n' +
        'data: {"type":"STATE_ENQUEUED","sessionId":"s1"}\n\n' +
        'data: {"type":"RUN_STARTED","runId":"r1"}\n\n',
    );

    await agent.runAgent({}, sub);
    await flush();

    // 仅合法 RUN_STARTED 被分发；其余静默忽略
    expect(sub.onRunStartedEvent).toHaveBeenCalledTimes(1);
    expect(sub.onRunFinishedEvent).not.toHaveBeenCalled();
    expect(agent.isRunning).toBe(true);
  });

  it('无 subscriber 时通道事件静默丢弃不抛错', async () => {
    const agent = new ChatAgent({ threadId: 'c1', token: 'tok' });
    frames.push('data: {"type":"RUN_STARTED","runId":"r1"}\n\n');
    agent.connect(); // 通道打开但未 attach subscriber（attach 阶段孤儿事件）
    await flush();
    // 不抛错即可（无 subscriber → dispatch 直接 return）
    expect(true).toBe(true);
  });

  it('catchUp：挂 subscriber 续接进行中 run 的事件，不 POST 新 run（修复刷新后消息断流）', async () => {
    const agent = new ChatAgent({ threadId: 'c1', token: 'tok' });
    const sub = makeSubscriber();
    frames.push(
      'data: {"type":"RUN_STARTED","runId":"r1"}\n\n' +
        'data: {"type":"TEXT_MESSAGE_START","messageId":"m1"}\n\n' +
        'data: {"type":"TEXT_MESSAGE_CONTENT","messageId":"m1","delta":"你"}\n\n' +
        'data: {"type":"RUN_FINISHED","runId":"r1"}\n\n',
    );

    agent.catchUp(sub); // 续接：只订阅、不 POST
    await flush();

    // 仅 GET 通道，无 POST（不触发新任务）；RUN_FINISHED 已把 isRunning 复位
    expect(order).toEqual(['GET']);
    expect(agent.isRunning).toBe(false);
    expect(sub.onRunStartedEvent).toHaveBeenCalledWith({ runId: 'r1' });
    expect(sub.onTextMessageStartedEvent).toHaveBeenCalledWith({ messageId: 'm1' });
    expect(sub.onTextMessageContentEvent).toHaveBeenCalledWith({ messageId: 'm1', delta: '你' });
    expect(sub.onRunFinishedEvent).toHaveBeenCalledWith({ runId: 'r1', outcome: { type: 'success' } });
    agent.dispose();
  });

  it('catchUp 草稿态（threadId=null）为 no-op：零网络请求', () => {
    const agent = new ChatAgent({ threadId: null, token: 'tok' });
    const sub = makeSubscriber();
    agent.catchUp(sub);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('abortRun：POST /chat/stop + 清 subscriber（后续事件丢弃）', async () => {
    const agent = new ChatAgent({ threadId: 'c1', token: 'tok' });
    const sub = makeSubscriber();
    await agent.runAgent({}, sub);
    expect(agent.isRunning).toBe(true);

    await agent.abortRun();

    expect(order.filter((o) => o === 'STOP').length).toBeGreaterThan(0);
    expect(agent.isRunning).toBe(false);
    // 清 subscriber 后事件丢弃
    frames.push('data: {"type":"RUN_FINISHED","runId":"r1"}\n\n');
    await flush();
    expect(sub.onRunFinishedEvent).not.toHaveBeenCalled();
  });

  it('通道 EOF 后指数退避重开 GET；disposed 后不再重连', async () => {
    vi.useFakeTimers();
    try {
      const agent = new ChatAgent({ threadId: 'c1', token: 'tok' });
      frames.push('');
      agent.connect();
      await vi.advanceTimersByTimeAsync(0); // flush 微任务：EOF → scheduleReconnect
      expect(getCalls()).toBe(1);

      await vi.advanceTimersByTimeAsync(1000); // 退避 1s 到点 → 关旧开新 GET
      expect(getCalls()).toBe(2);

      // disposed 后：第二轮的退避定时器被 dispose 清除，且 scheduleReconnect 直接短路
      agent.dispose();
      await vi.advanceTimersByTimeAsync(2000);
      expect(getCalls()).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('SSE 断连(EOF dead)后 runAgent 发送前兜底立即重连（fresh GET 先于 POST）', async () => {
    const agent = new ChatAgent({ threadId: 'c1', token: 'tok' });
    frames.push(''); // 首个 GET 立即 EOF → 通道变 dead（不再伪装为健康）
    agent.connect();
    await flush();
    expect(getCalls()).toBe(1); // 初始通道已断

    // 再次发送：发送前兜底应立即重开入站流（不等退避到点），再 POST
    frames.push('data: {"type":"RUN_STARTED","runId":"r1"}\n\n');
    const sub = makeSubscriber();
    await agent.runAgent({}, sub);
    expect(order).toEqual(['GET', 'GET', 'POST']); // 兜底重开 fresh GET 后才发送
    expect(sub.onRunStartedEvent).toHaveBeenCalledWith({ runId: 'r1' });
    agent.dispose();
  });
});