// ChatAgent：两段式 chat 传输（GET SSE 通道 + POST 仅发送）。
// 职责：通道打开/重连、SSE 解析、raw AG-UI 事件 → AgentSubscriber payload 归一化分发、
//       POST /chat（run/resume）与 POST /chat/stop、鉴权头注入。
// 决策依据：ADR-006 决策 3（自建 agent 取代 HttpAgent）；ADR-004 §7（不走 axios，鉴权显式注入）。
// 不掺业务：惰性建会话经 createConversation 注入（services/chat.ts 提供默认实现），避免反向依赖产生循环 import。
import type {
  ChatAgentSurface,
  AgentSubscriber,
  AgentMessage,
  AgentInterrupt,
  RunAgentParameters,
} from '@/schemas/agent';
import type { Artifact, ChatAcceptResponse, Conversation } from '@/schemas/chat';
import { chatApi } from '@/apis/chat';

/** 构造选项（业务解耦：惰性建会话与创建回调由 services/chat.ts 注入，避免本文件感知 store） */
interface ChatAgentOptions {
  threadId: string | null;
  token: string;
  /** 惰性建会话（threadId 为空时首次 runAgent 调用）；缺省则报错提示未注入 */
  createConversation?: () => Promise<Conversation>;
  /** 惰性建会话成功后回调（pages 用它把新会话挂进 store 列表） */
  onConversationCreated?: (conv: Conversation) => void;
}

/** SSE 通道内部状态（对应当前一条 GET 流；断开后由重连替换） */
type ChannelState = 'connecting' | 'live' | 'dead';

interface StreamChannel {
  controller: AbortController;
  /** 当前重连定时器句柄（dispose/重开前清除，避免重连打开已废弃通道） */
  retryTimer: ReturnType<typeof setTimeout> | null;
  /** 通道健康状态：connecting=fetch 进行中；live=已建立连接；dead=流已结束/异常待重连 */
  state: ChannelState;
  /** 等待通道就绪的协程（runAgent 发送前兜底检查，见 ensureChannelLive） */
  liveWaiters: Array<() => void>;
}

/** SSE 解析结果：data 载荷（raw AG-UI 事件对象）；字段未收窄，分发时再用类型守卫 */
type RawAgUiEvent = { type: string; [k: string]: unknown };

/** 重连指数退避参数（1s / 2s / 4s / … 上限 15s） */
const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 15000;
/** 发送前等通道就绪的兜底超时：约定时间仍未就绪也放行（POST 照发，错过事件由终态刷新兜底） */
const STREAM_READY_TIMEOUT_MS = 3000;

/**
 * 工具入参形态归一化：把后端可能下发的多种形态收敛为对象（ADR-016 决策 2）。
 * - 对象（非 null、非数组）→ 原样返回
 * - JSON 字符串 → 尝试 JSON.parse，解析出对象才采用（后端可能以字符串形态下发完整 args）
 * - 其余（null / 数组 / 非法 JSON / 其它类型 / 空串）→ 空对象
 *
 * 只做形态收敛，不裁剪字段；解析失败不抛错——一次 args 解析失败不应中断整条 SSE 流。
 */
function normalizeToolCallArgs(value: unknown): Record<string, unknown> {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (typeof value === 'string' && value.length > 0) {
    try {
      const parsed: unknown = JSON.parse(value);
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // 非法 JSON：落空对象，由调用方按「无入参」处理
    }
  }
  return {};
}

class ChatAgent implements ChatAgentSurface {
  threadId: string | null;
  messages: AgentMessage[] = [];
  isRunning = false;

  private options: ChatAgentOptions;
  /** 当前活跃 run 的订阅者；无订阅者时事件直接丢弃（含 attach 阶段孤儿事件） */
  private subscriber: AgentSubscriber | null = null;
  private channel: StreamChannel | null = null;
  /** 重连退避步进（agent 级，跨通道保留以指数递增；收到有效事件即归 0 续命） */
  private reconnectAttempt = 0;
  private disposed = false;

  constructor(options: ChatAgentOptions) {
    // 记录 threadId（草稿态为 null）；token 仅用于组装鉴权头，不持久化外露
    this.threadId = options.threadId;
    this.options = options;
  }

  /**
   * 发起 run/resume：保证 threadId → 保证通道 → POST 受理。返回 ChatAcceptResponse。
   * Promise 解析于「发送已受理」（两段式下 POST 只是触发信号，ADR-006 决策 1）；发送失败 reject；
   * run 的终态改由 GET 通道事件驱动，不再由本 promise 承载。
   */
  async runAgent(parameters: RunAgentParameters, subscriber: AgentSubscriber): Promise<ChatAcceptResponse> {
    this.subscriber = subscriber;
    this.isRunning = true;
    await this.ensureThreadId();
    // 发送前兜底：检查 SSE 通道健康，无通道 / 已断连则立即重连并等就绪再 POST。
    // 修复「SSE 断连后消息发出但页面无响应」：原 ensureChannel 用 !aborted 判健康伪装了断流状态，
    // 导致 POST 时通道未存活、run 事件全丢。此处确保 POST 前有一条已建立的 GET 流。
    await this.ensureChannelLive();
    // ! 确保函数后 threadId 必非空（草稿态建会话成功回填；失败已在上一步 throw 提前返回）
    const input = this.buildRunAgentInput(this.threadId!, this.messages, parameters);
    const resp = await fetch(chatApi.chatRunUrl(), {
      method: 'POST',
      headers: this.authHeaders(),
      body: JSON.stringify(input),
    });
    if (!resp.ok) {
      throw new Error(`/chat 发送失败 ${resp.status}`);
    }
    return (await resp.json()) as ChatAcceptResponse;
  }

  /**
   * 协作式停止：POST /chat/stop（幂等，best-effort）。停止分发后续事件，保住 hook 的 cancelled 态。
   */
  async abortRun(): Promise<void> {
    this.subscriber = null;
    this.isRunning = false;
    if (!this.threadId) return;
    try {
      const resp = await fetch(chatApi.chatStopUrl(), {
        method: 'POST',
        headers: this.authHeaders(),
        body: JSON.stringify({ threadId: this.threadId }),
      });
      if (resp.ok) {
        // 停止是 best-effort：后端幂等，失败静默，不解析响应体细节
        await resp.json().catch(() => undefined);
      }
      // 网络异常也不打断前端停止流程
    } catch {
      /* 网络异常不打断前端停止流程 */
    }
  }

  /**
   * 切换挂接会话（ADR-014：agent 实例稳定复用，由组件层在 conversationId 变化时调用）。
   * - 会话 id 变化 → 更新 threadId、清空回合消息与订阅，真实会话下打开/重开通道；
   * - null（草稿）→ 关闭通道。
   */
  attach(conversationId: string | null): void {
    if (conversationId === this.threadId) return;
    this.threadId = conversationId;
    this.messages = [];
    this.subscriber = null;
    this.isRunning = false;
    if (conversationId) {
      this.ensureChannel();
    } else {
      this.closeChannel();
      this.reconnectAttempt = 0;
    }
  }

  /**
   * 打开 GET 通道（组件挂载时 attach 该会话事件流，含进行中 run）。
   * 草稿态（threadId=null）为 no-op——通道在首次 runAgent 的 ensureThreadId 之后惰性打开，
   * 避免以 `conversation_id=null` 打无效请求（后端 parse i64 失败 422，见 ADR-006 决策 1 必填语义）。
   */
  connect(): void {
    if (!this.threadId) return;
    this.ensureChannel();
  }

  /**
   * 续接**进行中** run（attach 到 running / waiting 会话时由组件调用）：
   * 安装 subscriber 消费该会话后续事件流，**不** POST 新 run（不触发新任务）。
   * 草稿态（无 threadId）为 no-op——通道在首次 runAgent 惰性打开。
   * 修复「刷新 / 切换页面后仅拉到历史、未补 SSE 订阅导致消息断流、看不了进度」：
   * 此前 attach 只开通道不挂 subscriber，进行中 run 的事件在 dispatch 处被 `subscriber 为 null` 静默丢弃。
   */
  catchUp(subscriber: AgentSubscriber): void {
    if (!this.threadId) return;
    this.subscriber = subscriber;
    this.isRunning = true;
    this.ensureChannel();
  }

  /** 关闭通道 + 清订阅者（卸载清理；不 POST stop，run 继续后端执行，用户可刷新回来） */
  dispose(): void {
    this.disposed = true;
    this.subscriber = null;
    this.closeChannel();
  }

  addMessage(message: AgentMessage): void {
    this.messages = [...this.messages, message];
  }

  setMessages(messages: AgentMessage[]): void {
    this.messages = messages;
  }

  // ── 私有：threadId / 通道 ──

  /**
   * 保证 threadId 非空：草稿态首条消息先经 createConversation 建会话（缺省注入则报错）。
   * 公开暴露（ChatAgentSurface.ensureThreadId）供「文件上传编排」在 runAgent 前显式建会话；
   * 幂等（threadId 已非空直接返回），runAgent 仍复用同一逻辑。
   */
  async ensureThreadId(): Promise<void> {
    if (this.threadId) return;
    if (!this.options.createConversation) {
      throw new Error('ChatAgent 缺少会话创建能力');
    }
    const conv = await this.options.createConversation();
    this.threadId = conv.id;
    this.options.onConversationCreated?.(conv);
  }

  /**
   * 发送前兜底：确保存在一条「已建立」的 SSE 通道。
   * - 已 live → 直接复用；connecting → 等它就绪；
   * - 无通道 / 已 dead → 清退避后立即重开并等待就绪（不等指数退避到点，兜底尽快建立入站流）。
   * 仅在约定超时内仍不就绪才放行（POST 照发，事件错过由终态历史刷新兜底，spec/f-ai-chat.md 补充决策 4）。
   */
  private async ensureChannelLive(): Promise<void> {
    if (!this.threadId) return;
    const cur = this.channel;
    if (cur?.state === 'live') return;
    if (cur?.state === 'connecting') {
      await this.awaitLive(cur);
      return;
    }
    // 无通道 / dead：清掉 pending 重连定时器，退避归零立即重开
    this.closeChannel();
    this.reconnectAttempt = 0;
    this.ensureChannel();
    const opened = this.channel;
    if (opened) await this.awaitLive(opened);
  }

  /** 等通道就绪：live 即 resolve；就绪前挂起，超时 STREAM_READY_TIMEOUT_MS 兜底放行 */
  private awaitLive(ch: StreamChannel): Promise<void> {
    if (ch.state === 'live') return Promise.resolve();
    return new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        resolve();
      };
      ch.liveWaiters.push(finish);
      // 兜底超时：就绪信号未到也放行（运行事件可能错过，由终态刷新兜底）
      setTimeout(finish, STREAM_READY_TIMEOUT_MS);
    });
  }

  /**
   * 打开 SSE 通道（幂等：connecting 中 / 已 live → return；无通道 / dead → 先关旧再开新）。
   * fetch GET chatStreamUrl(threadId)，headers { Authorization: Bearer token, Accept: text/event-stream }。
   */
  private ensureChannel(): void {
    if (!this.threadId) return; // 草稿态守卫：通道惰性打开
    const cur = this.channel;
    if (cur && cur.state === 'connecting') return; // 正在建立，勿重复开流
    if (cur && cur.state === 'live') return; // 已存活，勿动
    this.closeChannel();
    const controller = new AbortController();
    const ch: StreamChannel = { controller, retryTimer: null, state: 'connecting', liveWaiters: [] };
    this.channel = ch;
    void this.openStream(controller);
  }

  /** 关闭当前通道并清理（触发 openStream 的 abort 分支，停止重连） */
  private closeChannel(): void {
    if (!this.channel) return;
    if (this.channel.retryTimer) {
      clearTimeout(this.channel.retryTimer);
      this.channel.retryTimer = null;
    }
    this.channel.controller.abort();
    this.channel = null;
  }

  /**
   * 流主体循环：读帧 → 解析 → 分发；流结束/异常 → 若非 disposed 且还有 threadId → 指数退避重连。
   */
  private async openStream(controller: AbortController): Promise<void> {
    try {
      // ! ensureChannel 入口已守卫 threadId 非空；openStream 仅在真实会话下被拉起
      const resp = await fetch(chatApi.chatStreamUrl(this.threadId!), {
        method: 'GET',
        headers: { Accept: 'text/event-stream', ...this.authHeaders() },
        signal: controller.signal,
      });
      if (!resp.ok) {
        throw new Error(`/chat/stream ${resp.status}`);
      }
      if (!resp.body) {
        throw new Error('/chat/stream 无响应体');
      }
      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      // 连接已建立（GET 被接受且有 body）→ 标记 live 并唤醒发送前等待者（确保 POST 前有入站流）
      if (this.channel?.controller === controller) {
        this.channel.state = 'live';
        const waiters = this.channel.liveWaiters;
        this.channel.liveWaiters = [];
        for (const fn of waiters) fn();
      }
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        // 按 \n\n 分隔 SSE 帧，取完前不做跨帧粘包
        let sepIdx = buffer.indexOf('\n\n');
        while (sepIdx !== -1) {
          const frame = buffer.slice(0, sepIdx);
          buffer = buffer.slice(sepIdx + 2);
          const data = this.parseSseFrame(frame);
          if (data) {
            // 服务器返回了有效帧 → 通道存活，退避步进归 0（续命，避免愈退愈远）
            this.reconnectAttempt = 0;
            this.dispatch(data);
          }
          sepIdx = buffer.indexOf('\n\n');
        }
      }
      // 正常 EOF（后端关闭流）→ 标记 dead 视为可重连场景
      if (this.channel?.controller === controller) this.channel.state = 'dead';
      this.scheduleReconnect();
    } catch (e) {
      if (this.disposed || controller.signal.aborted) return; // 正常关闭，不再重连
      if (this.channel?.controller === controller) this.channel.state = 'dead';
      this.scheduleReconnect();
      void e; // 重连场景不打扰用户（ADR-006 决策 3：重连自主可控）
    }
  }

  /**
   * 指数退避重连：按 reconnectAttempt 递增 1s/2s/4s/… 上限 15s。
   * 仅非 disposed 且仍挂接真实会话时生效；定时触发时先关旧通道再惰性重开。
   */
  private scheduleReconnect(): void {
    if (this.disposed || !this.threadId) return;
    const ch = this.channel;
    if (!ch || ch.controller.signal.aborted) return;
    const delay = Math.min(RECONNECT_BASE_MS * 2 ** this.reconnectAttempt, RECONNECT_MAX_MS);
    this.reconnectAttempt += 1;
    ch.retryTimer = setTimeout(() => {
      if (this.disposed || !this.threadId) return;
      this.closeChannel();
      this.ensureChannel();
    }, delay);
  }

  // ── 私有：鉴权 / SSE 解析 ──

  /** 构造 POST/GET 共用的鉴权头（无 token 时忽略 Authorization，与服务端匿名模式兼容） */
  private authHeaders(): Record<string, string> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.options.token) {
      headers.Authorization = `Bearer ${this.options.token}`;
    }
    return headers;
  }

  /**
   * 解析单帧：只取 data: 行；忽略注释行（: keepalive）与 id:/event: 行；返回 data 载荷字符串或 null。
   */
  private parseSseFrame(frame: string): string | null {
    const dataLines: string[] = [];
    for (const line of frame.split('\n')) {
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
      // 其余行（含 ':' 注释与 id:/event: 命名字段）忽略
    }
    if (dataLines.length === 0) return null;
    return dataLines.join('\n');
  }

  // ── 私有：分发 ──

  /**
   * raw AG-UI 事件（JSON 解析后）→ 归一化 payload → 分发到 subscriber。
   * 未知事件类型（STATE/ACTIVITY/RAW/CUSTOM 等）→ 静默忽略；subscriber 为 null → 直接丢弃。
   */
  private dispatch(rawJson: string): void {
    let raw: RawAgUiEvent;
    try {
      raw = JSON.parse(rawJson) as RawAgUiEvent;
    } catch {
      return; // 非 JSON 的非法载荷静默丢弃
    }
    if (!this.subscriber) return; // 无活跃 run（含 attach 阶段孤儿事件）→ 静默丢弃
    const sub = this.subscriber;
    switch (raw.type) {
      case 'RUN_STARTED':
        if (typeof raw.runId === 'string') sub.onRunStartedEvent?.({ runId: raw.runId });
        break;
      case 'RUN_FINISHED': {
        if (typeof raw.runId !== 'string') break;
        this.isRunning = false;
        const interrupts = this.normalizeInterrupts(raw.interrupts);
        sub.onRunFinishedEvent?.({
          runId: raw.runId,
          outcome: interrupts ? { type: 'interrupt', interrupts } : { type: 'success' },
        });
        break;
      }
      case 'RUN_ERROR': {
        // runId 可能缺失（run 启动即失败，尚未分配 runId，如模型不合法）：仍须上抛错误，
        // 否则 UI 会停留在 generating；hook 侧 runId 守卫已容忍缺失（仅活跃 run 非空且不匹配时剔除）。
        const runId = typeof raw.runId === 'string' ? raw.runId : undefined;
        this.isRunning = false;
        const message = typeof raw.message === 'string' ? raw.message : undefined;
        sub.onRunErrorEvent?.({ runId, message });
        break;
      }
      case 'TEXT_MESSAGE_START':
        if (typeof raw.messageId === 'string') sub.onTextMessageStartedEvent?.({ messageId: raw.messageId });
        break;
      case 'TEXT_MESSAGE_CONTENT':
        if (typeof raw.messageId === 'string' && typeof raw.delta === 'string') {
          sub.onTextMessageContentEvent?.({ messageId: raw.messageId, delta: raw.delta });
        }
        break;
      case 'TEXT_MESSAGE_END':
        if (typeof raw.messageId === 'string') {
          const buffer = typeof raw.textMessageBuffer === 'string' ? raw.textMessageBuffer : undefined;
          sub.onTextMessageEndEvent?.(buffer ? { messageId: raw.messageId, textMessageBuffer: buffer } : { messageId: raw.messageId });
        }
        break;
      case 'REASONING_MESSAGE_START':
        if (typeof raw.messageId === 'string') sub.onReasoningMessageStartedEvent?.({ messageId: raw.messageId });
        break;
      case 'REASONING_MESSAGE_CONTENT':
        if (typeof raw.messageId === 'string' && typeof raw.delta === 'string') {
          sub.onReasoningMessageContentEvent?.({ messageId: raw.messageId, delta: raw.delta });
        }
        break;
      case 'REASONING_MESSAGE_END':
        if (typeof raw.messageId === 'string') {
          const buffer = typeof raw.reasoningMessageBuffer === 'string' ? raw.reasoningMessageBuffer : undefined;
          sub.onReasoningMessageEndEvent?.(
            buffer ? { messageId: raw.messageId, reasoningMessageBuffer: buffer } : { messageId: raw.messageId },
          );
        }
        break;
      case 'TOOL_CALL_START':
        if (typeof raw.toolCallId === 'string') {
          const name = typeof raw.toolCallName === 'string' ? raw.toolCallName : undefined;
          sub.onToolCallStartedEvent?.({ toolCallId: raw.toolCallId, toolCallName: name });
        }
        break;
      case 'TOOL_CALL_ARGS':
        // 入参增量：只转发，拼接与解析归 hook（与 TEXT/REASONING 的 CONTENT 分支对称）。
        // 仅作 TOOL_CALL_END 未携带 args 时的兜底来源，非主路径（ADR-016 决策 2）。
        if (typeof raw.toolCallId === 'string' && typeof raw.delta === 'string') {
          sub.onToolCallArgsEvent?.({ toolCallId: raw.toolCallId, delta: raw.delta });
        }
        break;
      case 'TOOL_CALL_END':
        if (typeof raw.toolCallId === 'string') {
          sub.onToolCallEndEvent?.({
            toolCallId: raw.toolCallId,
            toolCallName: typeof raw.toolCallName === 'string' ? raw.toolCallName : '',
            // 形态归一化：后端可能下发对象或 JSON 字符串，禁止静默退化成空对象
            toolCallArgs: normalizeToolCallArgs(raw.toolCallArgs),
          });
        }
        break;
      case 'TOOL_CALL_RESULT':
        if (typeof raw.toolCallId === 'string') {
          sub.onToolCallResultEvent?.({
            toolCallId: raw.toolCallId,
            content: typeof raw.content === 'string' ? raw.content : '',
            isError: raw.isError === true,
          });
        }
        break;
      case 'STEP_STARTED':
        if (typeof raw.stepId === 'string') {
          const name = typeof raw.stepName === 'string' ? raw.stepName : undefined;
          sub.onStepStartedEvent?.({ stepId: raw.stepId, stepName: name });
        }
        break;
      case 'STEP_FINISHED':
        if (typeof raw.stepId === 'string') {
          const name = typeof raw.stepName === 'string' ? raw.stepName : undefined;
          sub.onStepFinishedEvent?.({ stepId: raw.stepId, stepName: name });
        }
        break;
      case 'artifact-updated': {
        // 产物更新：path 必填，suffix/size 可选收窄为对应类型后归一化为 Artifact 条目
        if (typeof raw.path !== 'string' || raw.path.length === 0) break;
        const artifact: Artifact = { path: raw.path };
        if (typeof raw.suffix === 'string') artifact.suffix = raw.suffix;
        if (typeof raw.size === 'string') artifact.size = raw.size;
        sub.onArtifactUpdatedEvent?.({ artifact });
        break;
      }
      default:
        // STATE_*/ACTIVITY_*/RAW/CUSTOM 等未知事件 → 忽略（不报错）
        break;
    }
  }

  /** 收窄 RUN_FINISHED 的 interrupts（缺省/非数组 → undefined，即 success 态） */
  private normalizeInterrupts(value: unknown): AgentInterrupt[] | undefined {
    if (!Array.isArray(value)) return undefined;
    const resolved: AgentInterrupt[] = [];
    for (const item of value) {
      if (typeof item === 'object' && item !== null && typeof (item as { id: unknown }).id === 'string') {
        const raw = item as Record<string, unknown>;
        resolved.push({
          id: raw.id as string,
          ...(typeof raw.reason === 'string' ? { reason: raw.reason } : {}),
          ...(typeof raw.message === 'string' ? { message: raw.message } : {}),
          ...(typeof raw.metadata === 'object' && raw.metadata !== null ? { metadata: raw.metadata as Record<string, unknown> } : {}),
        });
      }
    }
    return resolved.length > 0 ? resolved : undefined;
  }

  /** 组装 RunAgentInput（对齐 ag-ui prepareRunAgentInput 子集：threadId + messages + runParameters 透传） */
  private buildRunAgentInput(
    threadId: string,
    messages: AgentMessage[],
    parameters: RunAgentParameters,
  ): Record<string, unknown> {
    return {
      threadId,
      messages: messages.map((m) => ({
        id: m.id,
        role: m.role,
        ...(m.content !== undefined ? { content: m.content } : {}),
        ...(m.name !== undefined ? { name: m.name } : {}),
        ...(m.toolCallId !== undefined ? { toolCallId: m.toolCallId } : {}),
      })),
      ...(parameters.runId ? { runId: parameters.runId } : {}),
      ...(parameters.parentRunId ? { parentRunId: parameters.parentRunId } : {}),
      ...(parameters.resume ? { resume: parameters.resume } : {}), // resume 模式（ADR-005）
      ...(parameters.tools ? { tools: parameters.tools } : {}),
      ...(parameters.context ? { context: parameters.context } : {}),
      ...(parameters.forwardedProps ? { forwardedProps: parameters.forwardedProps } : {}),
    };
  }
}

export { ChatAgent };
export type { ChatAgentOptions };