// ChatAgent：两段式 chat 传输（GET SSE 通道 + POST 仅发送）。
// 职责：通道打开/重连、SSE 解析、raw AG-UI 事件 → AgentSubscriber payload 归一化分发、
//       POST /chat（run/resume）与 POST /chat/stop、鉴权头注入。
// 决策依据：ADR-006 决策 3（自建 agent 取代 HttpAgent）；ADR-004 §7（不走 axios，鉴权显式注入）。
// 本模块只做传输与分发，不掺业务（惰性建会话依赖注入，见 services/chat.ts）。
import type {
  ChatAgentSurface,
  AgentSubscriber,
  AgentMessage,
  RunAgentParameters,
  RunOutcome,
  AgentInterrupt,
} from '@/schemas/agent';
import type { ChatAcceptResponse, ChatStopResponse, Conversation, ResumeEntry } from '@/schemas/chat';
// @ag-ui/core 类型在 services 解析层落地（ADR-006 决策 2「保留为类型依赖」）：
// - RunAgentInput：派生 openapi 兼容子集 ChatRunAgentInput 的类型基线（openapi RunAgentInput 契约对齐）
// - EventType：raw 事件 type 字段用枚举常量而非魔法字符串（与 EventSchema 判别联合对齐）
import type { RunAgentInput } from '@ag-ui/core';
import { EventType } from '@ag-ui/core';
import { chatApi } from '@/apis/chat';

/** 通道就绪握手超时（默认 5s，超时放行 POST——事件丢失由终态拉历史兜底，见设计要点 7） */
const CHANNEL_READY_TIMEOUT_MS = 5000;

/** POST 发送侧超时（对齐 apis/base.ts axios 缺省 30s，见设计要点 15） */
const POST_TIMEOUT_MS = 30000;

/** 断线重连指数退避基数（1s / 2s / 4s / … 上限 15s） */
const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 15000;

/** 构造选项（业务解耦：惰性建会话与创建回调由 services/chat.ts 注入，避免本文件感知 store） */
interface ChatAgentOptions {
  threadId: string | null;
  token: string;
  /** 惰性建会话（threadId 为空时首次 runAgent 调用）；缺省则报错提示未注入 */
  createConversation?: () => Promise<Conversation>;
  /** 惰性建会话成功后回调（pages 用它把新会话挂进 store 列表） */
  onConversationCreated?: (conv: Conversation) => void;
}

/** SSE 通道内部状态 */
interface StreamChannel {
  controller: AbortController;
  retryCount: number;
  /** 通道就绪 Promise：收到首帧（订阅就绪 RAW 事件）后 resolve——POST 前必须 await，防止事件因通道未建而丢失（后端不补发） */
  ready: Promise<void>;
  /** 是否已收到该 run 的终态事件（RUN_FINISHED / RUN_ERROR）——后端收到终态后主动关闭流，此后 EOF 属预期，不再重连 */
  terminalReceived: boolean;
  /** 流是否已结束（EOF / 异常 / abort）——ensureChannel 以此判定「已断需重开」，避免在死通道上 POST 丢失事件；
   *  重建通道（scheduleReconnect / ensureChannel 重开）时复位 false */
  closed: boolean;
}

/**
 * 工具调用累积状态（按 toolCallId 索引）。
 * 协议（@ag-ui/core@0.0.57 ToolCall*EventSchema）：args 以 TOOL_CALL_ARGS 事件逐段 JSON 字符串 delta 到达，
 * TOOL_CALL_END 仅保证 toolCallId，不内嵌 name/args——必须由本层累积后在 END 时 JSON.parse 补全。
 */
interface ToolCallAccumulator {
  /** 来自 TOOL_CALL_START 的工具名 */
  toolCallName: string;
  /** TOOL_CALL_ARGS 的 delta 字符串数组（按到达顺序拼接后 JSON.parse） */
  argsDeltas: string[];
}

/** SSE 解析结果：data 载荷（raw AG-UI 事件对象） */
type RawAgUiEvent = { type: string; [k: string]: unknown };

/**
 * POST /chat 请求体（openapi RunAgentInput 契约：threadId/messages 必填、其余可空）。
 * @ag-ui/core 的 RunAgentInput 类型强约束 runId/state/messages.id 必填，与 openapi 可选性冲突
 * （设计要点 17：以 openapi.yaml 为准并修订类型使用方式）——以其为基线派生兼容子集，
 * 覆写 messages 为 openapi AguiMessage 最小结构 { role, content }。
 */
type ChatRunAgentInput = Omit<
  RunAgentInput,
  'runId' | 'state' | 'messages' | 'tools' | 'context' | 'forwardedProps' | 'resume'
> & {
  runId?: string;
  parentRunId?: string;
  resume?: ResumeEntry[];
  messages: Array<{ role: string; content: string | null }>;
  tools?: unknown[];
  context?: unknown[];
  forwardedProps?: Record<string, unknown>;
};

/** 类型守卫：对象（非 null / 非数组） */
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 字段收窄辅助：取 string 字段，非 string 时降级为空串（防御，见 coding-rule §3 typeof 守卫） */
function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** 给 Promise 加超时（超时 reject，调用方自行决定放行/上抛） */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`操作超时（${ms}ms）`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

class ChatAgent implements ChatAgentSurface {
  threadId: string | null;
  messages: AgentMessage[] = [];
  isRunning = false;

  private options: ChatAgentOptions;
  private subscriber: AgentSubscriber | null = null; // 当前活跃 run 的订阅者；无订阅者时事件直接丢弃
  private channel: StreamChannel | null = null;
  private toolCalls = new Map<string, ToolCallAccumulator>(); // toolCallId → 累积（工具参数，见 ToolCallAccumulator）
  private channelReadyResolve: (() => void) | null = null; // 当前通道就绪 resolve（首帧到达时调用）
  private disposed = false;

  constructor(options: ChatAgentOptions) {
    // 记录 threadId（草稿态为 null）；token 仅用于组装鉴权头，不持久化外露
    this.options = options;
    this.threadId = options.threadId;
  }

  /**
   * 发起 run/resume：保证 threadId → 保证通道就绪 → POST 受理。返回 ChatAcceptResponse。
   * Promise 解析于「发送已受理」（两段式下 POST 只是触发信号，ADR-006 决策 1）；发送失败 reject。
   */
  async runAgent(parameters: RunAgentParameters, subscriber: AgentSubscriber): Promise<ChatAcceptResponse> {
    // 1. subscriber 注册为当前活跃订阅者；isRunning = true
    this.subscriber = subscriber;
    this.isRunning = true;
    try {
      // 2. 草稿态首条消息：先建会话再发
      await this.ensureThreadId();
      // 3. 通道未开则开；已断则先关再重开；并等待 ready（订阅就绪 RAW 事件）后才继续
      await this.ensureChannel();
      const threadId = this.threadId;
      if (!threadId) {
        throw new Error('ChatAgent 缺少会话 ID'); // ensureThreadId 后必非空，防御
      }
      // 4. 组装 RunAgentInput（messages 映射 AguiMessage 最小结构）并 POST /chat（带超时）
      const body = this.buildRunAgentInput(threadId, this.messages, parameters);
      const resp = await this.postJsonWithTimeout(chatApi.chatRunUrl(), body);
      // 5. POST 成功 → 返回受理响应；非 2xx → throw
      if (!resp.ok) {
        throw new Error(`POST /chat 受理失败（HTTP ${resp.status}）`);
      }
      const accept: unknown = await resp.json();
      return this.parseAcceptResponse(accept);
    } catch (err) {
      // 6. 任一步骤失败（建会话/开通道/POST 均可能）→ 复位 isRunning 并清 toolCalls
      //    （避免失败后残留活跃态导致 abortRun/发送守卫误判；hook 侧 catch 已把占位消息置 failed，见步骤 06）
      //    ⚠️ 不清 subscriber：保留被动订阅（attach 实时回显不因一次 POST 失败而中断——
      //    e.g. 422 running 被拒时该会话仍可能有进行中 run，其后续事件应继续回显；hook 侧已清
      //    assistantMessageIdRef，后续事件经防御模型处理）。abortRun/dispose 才清 subscriber。
      this.isRunning = false;
      this.toolCalls.clear();
      throw err;
    }
  }

  /**
   * 协作式停止：POST /chat/stop（幂等，ADR-025）。返回 ChatStopResponse 供 hook 消费
   * （accepted=已写入取消标志 / waiting_hint=ask_user 挂起提示走 resume / noop=无运行中 run）。
   * 停止分发后续事件，保住 hook 的 cancelled 态。
   */
  async abortRun(): Promise<ChatStopResponse> {
    // 1. 不再把停止后的事件喂给 hook；清理本 run 工具累积
    this.subscriber = null;
    this.toolCalls.clear();
    this.isRunning = false;
    // 2. threadId 为 null（草稿态从未建会话，无 run 可停）→ 直接返回 noop
    const threadId = this.threadId;
    if (!threadId) {
      return { status: 'noop', message: '无运行中的 run' };
    }
    // 3. threadId 存在 → POST /chat/stop → 返回解析后的 ChatStopResponse
    try {
      const resp = await this.postJsonWithTimeout(chatApi.chatStopUrl(), { threadId });
      if (!resp.ok) {
        return { status: 'noop', message: '停止请求失败' };
      }
      const raw: unknown = await resp.json();
      if (!isObject(raw)) {
        return { status: 'noop', message: '停止请求失败' };
      }
      if (raw.status === 'accepted' || raw.status === 'waiting_hint' || raw.status === 'noop') {
        return {
          status: raw.status,
          message: typeof raw.message === 'string' ? raw.message : '',
        };
      }
      return { status: 'noop', message: '停止请求失败' };
    } catch {
      // 4. 请求失败（网络/非 2xx）→ 静默归一为 noop（停止是 best-effort，后端幂等；错误不打断 UI 已置的 cancelled 态）
      return { status: 'noop', message: '停止请求失败' };
    }
  }

  /** 打开 GET 通道（组件挂载时 attach 该会话事件流，含进行中 run；切会话经 key 重挂载 = 新 agent = 新通道）。草稿态（threadId=null）跳过——通道只能 attach 已存在会话。 */
  connect(): void {
    void this.ensureChannel();
  }

  /**
   * 被动订阅注册（attach 阶段实时回显，用户决策 2026-08-18）。
   * 组件挂载时 hook 调用（connect() 之后）：此后通道事件不再整体丢弃，而是分发到该 subscriber，
   * 由 hook 的防御式增量模型处理（START 建项 / 孤儿 delta 丢弃 / 终态触发 onRunFinished 拉历史收敛）。
   * runAgent 调用时覆写为 run 级 subscriber；abortRun / dispose 置 null（此后事件丢弃，终态标记仍记录）。
   */
  setSubscriber(subscriber: AgentSubscriber | null): void {
    this.subscriber = subscriber;
  }

  /** 关闭通道 + 清订阅者（卸载清理；不 POST stop，run 继续后端执行，用户可刷新回来） */
  dispose(): void {
    this.disposed = true;
    this.subscriber = null;
    this.channel?.controller.abort();
    this.channel = null;
  }

  addMessage(message: AgentMessage): void {
    this.messages = [...this.messages, message];
  }

  setMessages(messages: AgentMessage[]): void {
    this.messages = messages;
  }

  // ── 私有：threadId / 通道 ──

  private async ensureThreadId(): Promise<void> {
    if (this.threadId) return;
    const createConversation = this.options.createConversation;
    if (!createConversation) {
      throw new Error('ChatAgent 缺少会话创建能力');
    }
    const conv = await createConversation();
    this.threadId = conv.id;
    this.options.onConversationCreated?.(conv);
  }

  /**
   * 打开 SSE 通道（幂等：已开且未断 → 等待就绪后 return；已断/已终态关闭 → 先关旧再开新）。
   * 草稿态守卫：threadId 为空（null）时直接 return——GET /chat/stream 的 conversation_id 必填
   * （openapi 400 缺失 / 422 非数字），通道只能 attach 已存在会话；草稿态在首次 runAgent 的
   * ensureThreadId 拿到 id 后再开。
   */
  private async ensureChannel(): Promise<void> {
    if (!this.threadId) return; // 草稿态守卫（含 connect() 路径）
    const current = this.channel;
    // 已开且未断且未终态 → 等待就绪（幂等）
    if (current && !current.closed && !current.terminalReceived) {
      await this.awaitReady(current);
      return;
    }
    // 已断（closed）或已终态关闭（terminalReceived）→ 先 abort 旧 controller 再开新通道
    current?.controller.abort();
    const controller = new AbortController();
    const ready = new Promise<void>((resolve) => {
      this.channelReadyResolve = resolve;
    });
    this.channel = {
      controller,
      // 继承旧通道退避计数（指数退避跨重连持续递增，上限见 scheduleReconnect）
      retryCount: current ? current.retryCount : 0,
      ready,
      terminalReceived: false,
      closed: false,
    };
    // 异步开流（不阻塞调用方）
    void this.openStream(controller);
    // 等待订阅就绪握手（首帧）；超时放行（事件丢失由终态拉历史兜底）
    await this.awaitReady(this.channel);
  }

  /** 等待通道就绪（带超时；超时放行不抛错——见设计要点 7） */
  private async awaitReady(channel: StreamChannel): Promise<void> {
    try {
      await withTimeout(channel.ready, CHANNEL_READY_TIMEOUT_MS);
    } catch {
      // 握手超时：放行 POST（早期事件丢失由终态拉历史兜底，见 README 已知边界）
    }
  }

  /**
   * 流主体循环：读帧 → 解析 → 分发；流结束/异常 → 重连判定。
   * 重连判定（区分「终态关闭」「attach 无 run 进行」「异常断开」；重连前提 = 有消费方 + 有进行中 run + 未终态）：
   *   - disposed：正常关闭，不重连
   *   - controller.signal.aborted：主动关闭（dispose/切会话），不重连
   *   - channel.terminalReceived 为 true：已收到 RUN_FINISHED / RUN_ERROR，后端按契约主动关流，
   *     EOF 属预期收尾，**不重连**（避免 run 结束后无限重开通道）；下一次 runAgent 的
   *     ensureChannel 会重建通道（terminalReceived 复位）
   *   - subscriber 为 null（dispose / abortRun 之后）：不重连——无消费方时事件本就丢弃，
   *     重连无收益；下一次 runAgent 的 ensureChannel 按 closed 判定重开通道，事件零丢失
   *   - !isRunning（attach 阶段未收到任何 run 进行证据）：不重连——attach 到「无进行中 run /
   *     已结束」会话时后端可能立即关流（无事件可发），此时重连会死循环；无 STARTED 类事件 =
   *     无 run 活跃，EOF 属空闲关流。attach 到进行中 run 时 RUN_STARTED 或消息级 STARTED
   *     会将 isRunning 置位（见 dispatch），此后 EOF 才走重连（实时回显期间断线可恢复）
   *   - 其余（run 进行中网络异常 / 服务重启）→ 指数退避重连（1s / 2s / 4s / … 上限 15s）
   */
  private async openStream(controller: AbortController): Promise<void> {
    try {
      const threadId = this.threadId;
      if (!threadId) return; // 草稿态守卫（理论不可达：openStream 仅在 ensureChannel 内调用）
      const resp = await fetch(chatApi.chatStreamUrl(threadId), {
        headers: {
          Authorization: `Bearer ${this.options.token}`,
          Accept: 'text/event-stream',
        },
        signal: controller.signal,
      });
      if (!resp.ok) {
        throw new Error(`/chat/stream ${resp.status}`);
      }
      const body = resp.body;
      if (!body) {
        throw new Error('/chat/stream 无响应体');
      }
      const reader = body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      // 读流循环：按 SSE 帧边界切分（兼容 \n\n 与 \r\n\r\n），逐帧解析分发
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let boundary = findFrameBoundary(buffer);
        while (boundary) {
          const frame = buffer.slice(0, boundary.start);
          buffer = buffer.slice(boundary.start + boundary.sepLen);
          this.processFrame(frame, controller);
          boundary = findFrameBoundary(buffer);
        }
      }
      // 流被服务端正常关闭（EOF 但未收到终态）——对进行中 run 而言等同断线，走重连判定
      this.handleStreamEnd(controller);
    } catch {
      this.handleStreamEnd(controller);
    } finally {
      // 流结束标记（EOF / 异常 / abort 均置位）——ensureChannel 据此判定「已断」，
      // 避免后续 runAgent 在已关闭的通道上直接 POST（事件全丢）
      if (this.channel?.controller === controller) {
        this.channel.closed = true;
      }
    }
  }

  /**
   * 流结束（EOF / 异常）后的重连判定（区分「终态关闭」「attach 无 run 进行」「异常断开」；
   * 重连前提 = 有消费方 + 有进行中 run + 未终态，见 openStream 注释）：
   *   - controller.signal.aborted：主动关闭（dispose/切会话），不重连
   *   - channel.terminalReceived 为 true：已收到 RUN_FINISHED / RUN_ERROR，后端按契约主动关流，
   *     EOF 属预期收尾，**不重连**（避免 run 结束后无限重开通道）；下一次 runAgent 的
   *     ensureChannel 会重建通道（terminalReceived 复位）
   *   - subscriber 为 null（dispose / abortRun 之后）：不重连——无消费方时事件本就丢弃，
   *     重连无收益；下一次 runAgent 的 ensureChannel 按 closed 判定重开通道，事件零丢失
   *   - !isRunning（attach 阶段未收到任何 run 进行证据）：不重连——attach 到「无进行中 run /
   *     已结束」会话时后端可能立即关流（无事件可发），此时重连会死循环；无 STARTED 类事件 =
   *     无 run 活跃，EOF 属空闲关流。attach 到进行中 run 时 RUN_STARTED 或消息级 STARTED
   *     会将 isRunning 置位（见 dispatch），此后 EOF 才走重连（实时回显期间断线可恢复）
   *   - 其余（run 进行中网络异常 / 服务重启）→ 指数退避重连（1s / 2s / 4s / … 上限 15s）
   */
  private handleStreamEnd(controller: AbortController): void {
    // 正常关闭（dispose / abort）：不重连
    if (controller.signal.aborted || this.disposed) return;
    // 终态后 EOF：后端按契约关流，不重连
    if (this.channel?.terminalReceived) return;
    // dispose / abortRun 之后无消费方：不重连（下一次 runAgent 的 ensureChannel 按 closed 重开）
    if (!this.subscriber) return;
    // attach 阶段无 run 进行证据：不重连（防死循环）
    if (!this.isRunning) return;
    // 其余（run 进行中网络异常 / 服务重启）→ 指数退避重连
    this.scheduleReconnect();
  }

  /** 指数退避重连（1s / 2s / 4s / … 上限 15s）：延后重建通道 */
  private scheduleReconnect(): void {
    const current = this.channel;
    if (!current || this.disposed) return;
    const delay = Math.min(RECONNECT_BASE_MS * 2 ** current.retryCount, RECONNECT_MAX_MS);
    current.retryCount += 1;
    setTimeout(() => {
      if (this.disposed) return;
      void this.ensureChannel();
    }, delay);
  }

  // ── 私有：SSE 解析 ──

  /**
   * 解析单帧：只取 data: 行；忽略注释行（: keepalive）与 id:/event: 行；返回 data 载荷字符串或 null。
   * 兼容 SSE 标准行分隔（\r\n 与 \n 均合法，按行 trim 掉尾部 \r）；多行 data 以 \n 拼接。
   */
  private parseSseFrame(frame: string): string | null {
    const dataLines: string[] = [];
    for (const line of frame.split(/\r?\n/)) {
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
      // 注释行（: keepalive）与 id:/event: 行 → 忽略
    }
    if (dataLines.length === 0) return null;
    return dataLines.join('\n');
  }

  /** 处理一帧：就绪握手 → JSON 解析 → 分发（非 JSON 帧忽略不打断流，见设计要点 16） */
  private processFrame(frame: string, controller: AbortController): void {
    const data = this.parseSseFrame(frame);
    if (data === null) return; // 纯注释 / 心跳帧
    // 通道就绪握手：收到任意 data 帧（含订阅就绪 RAW 事件）即 resolve，不依赖 JSON 解析成功
    if (this.channel?.controller === controller && this.channelReadyResolve) {
      this.channelReadyResolve();
      this.channelReadyResolve = null;
    }
    let raw: unknown;
    try {
      raw = JSON.parse(data);
    } catch {
      return; // 非 JSON 帧：忽略该帧继续（防御，不打断流）
    }
    if (!isObject(raw)) return;
    this.dispatch(raw as RawAgUiEvent);
  }

  // ── 私有：分发 ──

  /**
   * raw AG-UI 事件 → 归一化 payload → 分发到 subscriber。
   * 未知事件类型（STATE_* / ACTIVITY_* / RAW / CUSTOM / TOOL_CALL_CHUNK 等）与「订阅就绪 RAW 事件」→ 静默忽略。
   * subscriber 为 null（dispose / abortRun 之后）→ 直接丢弃；attach 阶段 hook 已注册被动 subscriber（setSubscriber），
   * 事件进入防御式增量模型（实时回显），不再整体丢弃。
   * 工具调用参数经本层累积：TOOL_CALL_START 记 name、TOOL_CALL_ARGS 拼 delta、TOOL_CALL_END JSON.parse 后分发。
   */
  private dispatch(raw: RawAgUiEvent): void {
    // 终态事件先于 subscriber 守卫处理：无论有无订阅者都复位 isRunning 并记录 terminalReceived——
    // 否则 attach 阶段 / abortRun 之后到达的 RUN_FINISHED/RUN_ERROR 被丢弃，terminalReceived 永不置位，
    // 后端按契约关流后的 EOF 会被误判为「异常断开」而重连（与「终态后不重连」意图相悖，见设计要点 4）
    if (raw.type === EventType.RUN_FINISHED || raw.type === EventType.RUN_ERROR) {
      this.isRunning = false;
      this.markTerminal();
      this.toolCalls.clear(); // 终态清理本 run 工具累积（与 hook 清 buffer 对称）
    }
    if (!this.subscriber) return;

    switch (raw.type) {
      case EventType.RUN_STARTED:
        // RUN_STARTED 证明 run 活跃（attach 场景置位 isRunning，使断线可走重连恢复）
        this.isRunning = true;
        this.subscriber.onRunStartedEvent?.({ runId: str(raw.runId) });
        break;
      case EventType.RUN_FINISHED:
        this.subscriber.onRunFinishedEvent?.({
          runId: str(raw.runId),
          outcome: this.parseOutcome(raw.outcome),
        });
        break;
      case EventType.RUN_ERROR:
        // 协议 RUN_ERROR 仅保证 message/code，runId 属 passthrough——有则带、无则省略（hook 守卫短路放行，见步骤 06）
        this.subscriber.onRunErrorEvent?.({
          ...(typeof raw.runId === 'string' ? { runId: raw.runId } : {}),
          ...(typeof raw.message === 'string' ? { message: raw.message } : {}),
        });
        break;
      case EventType.TEXT_MESSAGE_START:
      case EventType.REASONING_MESSAGE_START:
      case EventType.TOOL_CALL_START:
        // 消息/工具级 STARTED 事件同样证明 run 活跃（attach 场景 RUN_STARTED 可能已丢，后端不补发）——
        // 置位 isRunning，使「attach 实时回显期间断线」也能按重连条件恢复（见 openStream 重连判定）
        this.isRunning = true;
        break;
      default:
        break;
    }

    switch (raw.type) {
      case EventType.TEXT_MESSAGE_START:
        this.subscriber.onTextMessageStartedEvent?.({ messageId: str(raw.messageId) });
        break;
      case EventType.TEXT_MESSAGE_CONTENT:
        this.subscriber.onTextMessageContentEvent?.({
          messageId: str(raw.messageId),
          delta: str(raw.delta),
        });
        break;
      case EventType.TEXT_MESSAGE_END:
        this.subscriber.onTextMessageEndEvent?.({
          messageId: str(raw.messageId),
          ...(typeof raw.textMessageBuffer === 'string' ? { textMessageBuffer: raw.textMessageBuffer } : {}),
        });
        break;
      case EventType.REASONING_MESSAGE_START:
        this.subscriber.onReasoningMessageStartedEvent?.({ messageId: str(raw.messageId) });
        break;
      case EventType.REASONING_MESSAGE_CONTENT:
        this.subscriber.onReasoningMessageContentEvent?.({
          messageId: str(raw.messageId),
          delta: str(raw.delta),
        });
        break;
      case EventType.REASONING_MESSAGE_END:
        this.subscriber.onReasoningMessageEndEvent?.({
          messageId: str(raw.messageId),
          ...(typeof raw.reasoningMessageBuffer === 'string' ? { reasoningMessageBuffer: raw.reasoningMessageBuffer } : {}),
        });
        break;
      case EventType.TOOL_CALL_START: {
        const toolCallId = str(raw.toolCallId);
        const toolCallName = typeof raw.toolCallName === 'string' ? raw.toolCallName : '';
        this.toolCalls.set(toolCallId, { toolCallName, argsDeltas: [] });
        this.subscriber.onToolCallStartedEvent?.({
          toolCallId,
          ...(toolCallName ? { toolCallName } : {}),
        });
        break;
      }
      case EventType.TOOL_CALL_ARGS: {
        // 仅累积，不分发（参数是 JSON 字符串片段，UI 在 END 才需要完整对象，见设计要点 12/13）
        const acc = this.toolCalls.get(str(raw.toolCallId));
        if (acc) acc.argsDeltas.push(str(raw.delta));
        break;
      }
      case EventType.TOOL_CALL_END: {
        const toolCallId = str(raw.toolCallId);
        const acc = this.toolCalls.get(toolCallId);
        this.toolCalls.delete(toolCallId);
        if (!acc) break; // 孤儿 END（未收到过 START）→ 丢弃
        this.subscriber.onToolCallEndEvent?.({
          toolCallId,
          toolCallName: acc.toolCallName,
          toolCallArgs: this.parseToolCallArgs(acc.argsDeltas),
        });
        break;
      }
      case EventType.TOOL_CALL_RESULT:
        this.subscriber.onToolCallResultEvent?.({
          toolCallId: str(raw.toolCallId),
          content: str(raw.content),
          ...(typeof raw.isError === 'boolean' ? { isError: raw.isError } : {}),
        });
        break;
      case EventType.STEP_STARTED:
        this.subscriber.onStepStartedEvent?.({ stepName: str(raw.stepName) }); // 协议仅 stepName，无 stepId
        break;
      case EventType.STEP_FINISHED:
        this.subscriber.onStepFinishedEvent?.({ stepName: str(raw.stepName) });
        break;
      default:
        // STATE_*/ACTIVITY_*/RAW/CUSTOM/TOOL_CALL_CHUNK → 忽略（不报错）
        break;
    }
  }

  /** 记录终态：后端收到终态后按契约关流，此后 EOF 不重连 */
  private markTerminal(): void {
    if (this.channel) {
      this.channel.terminalReceived = true;
    }
  }

  /** 拼接 TOOL_CALL_ARGS delta 并 JSON.parse；解析失败（非 JSON / 空）兜底为 {}（防御，不打断分发） */
  private parseToolCallArgs(argsDeltas: string[]): Record<string, unknown> {
    const joined = argsDeltas.join('');
    if (!joined) return {};
    try {
      const parsed: unknown = JSON.parse(joined);
      return isObject(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  /** 解析 RUN_FINISHED.outcome（ag-ui 标准：{ type: 'success' } | { type: 'interrupt', interrupts }），逐字段守卫收窄 */
  private parseOutcome(raw: unknown): RunOutcome {
    if (!isObject(raw)) return { type: 'success' }; // 缺省按 success（防御）
    if (raw.type === 'interrupt') {
      return {
        type: 'interrupt',
        interrupts: Array.isArray(raw.interrupts) ? raw.interrupts.filter(this.isInterruptGuard) : [],
      };
    }
    return { type: 'success' };
  }

  /** 类型守卫：raw interrupt 对象 → AgentInterrupt（逐字段 typeof 收窄） */
  private isInterruptGuard(raw: unknown): raw is AgentInterrupt {
    return isObject(raw) && typeof raw.id === 'string';
  }

  /**
   * 组装 RunAgentInput（对齐 openapi RunAgentInput：threadId + messages 必填、其余可空）。
   * messages 映射为 openapi AguiMessage 最小结构 `{ role, content }`（后端仅取末条 user 消息作为 input、
   * 完整历史从 DB 加载，多余字段无意义且可能破坏 serde 契约），剥离 AgentMessage 的 id/name/toolCallId。
   * 返回体类型以 @ag-ui/core 的 RunAgentInput 为基线派生（ADR-006 决策 2「@ag-ui/core 保留为类型依赖」的
   * 落地验收点，见设计要点 17；openapi 可选性冲突以 openapi.yaml 为准）。
   */
  private buildRunAgentInput(
    threadId: string,
    messages: AgentMessage[],
    parameters: RunAgentParameters,
  ): ChatRunAgentInput {
    return {
      threadId,
      messages: messages.map((m) => ({ role: m.role, content: m.content ?? null })), // AguiMessage 最小结构
      ...(parameters.runId ? { runId: parameters.runId } : {}),
      ...(parameters.parentRunId ? { parentRunId: parameters.parentRunId } : {}),
      ...(parameters.resume ? { resume: parameters.resume } : {}), // resume 模式（ADR-005）
      ...(parameters.tools ? { tools: parameters.tools } : {}),
      ...(parameters.context ? { context: parameters.context } : {}),
      ...(parameters.forwardedProps ? { forwardedProps: parameters.forwardedProps } : {}),
    };
  }

  /** 解析 POST /chat 受理响应（字段守卫收窄，禁止不安全断言） */
  private parseAcceptResponse(raw: unknown): ChatAcceptResponse {
    if (!isObject(raw)) {
      throw new Error('POST /chat 受理响应格式异常');
    }
    const { conversationId, jobId, status, jobType } = raw;
    if (typeof conversationId !== 'string' || typeof jobId !== 'string') {
      throw new Error('POST /chat 受理响应缺少 conversationId/jobId');
    }
    if (status !== 'accepted') {
      throw new Error(`POST /chat 受理异常：status=${String(status)}`);
    }
    return {
      conversationId,
      jobId,
      status: 'accepted',
      jobType: jobType === 'resume' ? 'resume' : 'run',
    };
  }

  /** POST JSON（带 AbortController 超时，对齐 axios 缺省 30s，见设计要点 15） */
  private async postJsonWithTimeout(url: string, body: unknown): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), POST_TIMEOUT_MS);
    try {
      return await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.options.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * 查找完整 SSE 帧边界：返回帧起点（分隔符位置）与分隔符长度；无完整帧返回 null。
 * 兼容 \n\n 与 \r\n\r\n 两种帧分隔（见设计要点 16），取最先出现者。
 */
function findFrameBoundary(buffer: string): { start: number; sepLen: number } | null {
  const lf = buffer.indexOf('\n\n');
  const crlf = buffer.indexOf('\r\n\r\n');
  if (crlf !== -1 && (lf === -1 || crlf < lf)) {
    return { start: crlf, sepLen: 4 };
  }
  if (lf !== -1) {
    return { start: lf, sepLen: 2 };
  }
  return null;
}

export { ChatAgent };
export type { ChatAgentOptions };
