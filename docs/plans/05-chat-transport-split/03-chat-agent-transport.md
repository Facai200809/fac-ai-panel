# 步骤 03：ChatAgent 传输层

> 文件：`src/services/chat-agent.ts`（新增）
> 依赖：[步骤 01](./01-schemas-and-deps.md)（payload/表面类型）、[步骤 02](./02-apis.md)（端点 URL）

---

## 目标

实现自建轻量 `ChatAgent`：fetch + SSE 解析 + 事件分发 + 通道管理与断线重连 + POST run/stop + 鉴权，承载两段式传输。**本步骤只做传输与分发，不掺业务**（惰性建会话依赖注入，见步骤 04）。

---

## 模块结构

```
src/services/chat-agent.ts   [新增] ChatAgent（实现 ChatAgentSurface）
```

---

## 核心定义

```typescript
// ChatAgent：两段式 chat 传输（GET SSE 通道 + POST 仅发送）。
// 职责：通道打开/重连、SSE 解析、raw AG-UI 事件 → AgentSubscriber payload 归一化分发、
//       POST /chat（run/resume）与 POST /chat/stop、鉴权头注入。
// 决策依据：ADR-006 决策 3（自建 agent 取代 HttpAgent）；ADR-004 §7（不走 axios，鉴权显式注入）。
import type {
  ChatAgentSurface,
  AgentSubscriber,
  AgentMessage,
  RunAgentParameters,
  RunOutcome,
  AgentInterrupt,
} from '@/schemas/agent';
import type { ChatAcceptResponse, ChatStopResponse, Conversation } from '@/schemas/chat';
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

/** SSE 通道内部状态 */
interface StreamChannel {
  controller: AbortController;
  retryCount: number;
  /** 通道就绪 Promise：收到首帧（订阅就绪 RAW 事件）后 resolve——POST 前必须 await，防止事件因通道未建而丢失（后端不补发） */
  ready: Promise<void>;
  /** 是否已收到该 run 的终态事件（RUN_FINISHED / RUN_ERROR）——后端收到终态后主动关闭流，此后 EOF 属预期，不再重连 */
  terminalReceived: boolean;
}

/** SSE 解析结果：data 载荷（raw AG-UI 事件对象） */
type RawAgUiEvent = { type: string; [k: string]: unknown };

class ChatAgent implements ChatAgentSurface {
  threadId: string | null;
  messages: AgentMessage[] = [];
  isRunning = false;

  private options: ChatAgentOptions;
  private subscriber: AgentSubscriber | null = null; // 当前活跃 run 的订阅者；无订阅者时事件直接丢弃
  private channel: StreamChannel | null = null;
  private disposed = false;

  constructor(options: ChatAgentOptions) {
    // 记录 threadId（草稿态为 null）；token 仅用于组装鉴权头，不持久化外露
  }

  /**
   * 发起 run/resume：保证 threadId → 保证通道就绪 → POST 受理。返回 ChatAcceptResponse。
   * Promise 解析于「发送已受理」（两段式下 POST 只是触发信号，ADR-006 决策 1）；发送失败 reject。
   */
  async runAgent(parameters: RunAgentParameters, subscriber: AgentSubscriber): Promise<ChatAcceptResponse> {
    // 1. subscriber 注册为当前活跃订阅者；isRunning = true
    // 2. await this.ensureThreadId()              —— 草稿态首条消息：先建会话再发
    // 3. await this.ensureChannel()                —— 通道未开则开；已断则先关再重开；
    //                                                 并等待 ready（订阅就绪 RAW 事件）后才继续
    // 4. 组装 RunAgentInput（messages 映射 AguiMessage 最小结构，见 buildRunAgentInput）并 POST /chat
    // 5. POST 成功 → 返回受理响应；非 2xx → throw new Error(消息)
  }

  /**
   * 协作式停止：POST /chat/stop（幂等，ADR-025）。返回 ChatStopResponse 供 hook 消费
   * （accepted=已写入取消标志 / waiting_hint=ask_user 挂起提示走 resume / noop=无运行中 run）。
   * 停止分发后续事件，保住 hook 的 cancelled 态。
   */
  async abortRun(): Promise<ChatStopResponse> {
    // 1. subscriber = null（不再把停止后的事件喂给 hook）
    // 2. isRunning = false
    // 3. threadId 存在 → POST /chat/stop → 返回解析后的 ChatStopResponse
    //    （waiting_hint 时调用方（hook）应保持 waiting 态并提示，不置 cancelled——见步骤 06）
    // 4. 请求失败（网络/非 2xx）→ 静默返回 { status: 'noop', message: '停止请求失败' }
    //    （停止是 best-effort，后端幂等；错误不打断 UI 已置的 cancelled 态）
  }

  /** 打开 GET 通道（组件挂载时 attach 该会话事件流，含进行中 run；切会话经 key 重挂载 = 新 agent = 新通道）。草稿态（threadId=null）跳过——通道只能 attach 已存在会话。 */
  connect(): void {
    this.ensureChannel();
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
    // threadId 非空 → return
    // 否则调 options.createConversation()（未注入 → throw new Error('ChatAgent 缺少会话创建能力')）
    // 成功 → this.threadId = conv.id；options.onConversationCreated?.(conv)
  }

  /**
   * 打开 SSE 通道（幂等：已开且未断 → return；已断 → 先关旧再开新）。
   * 草稿态守卫：threadId 为空（null）时直接 return——GET /chat/stream 的 conversation_id 必填
   * （openapi 400 缺失 / 422 非数字），通道只能 attach 已存在会话；草稿态在首次 runAgent 的
   * ensureThreadId 拿到 id 后再开。
   * fetch GET chatStreamUrl(threadId)，headers { Authorization: Bearer token, Accept: text/event-stream }。
   * 经 response.body.getReader() 读流，TextDecoder 增量解码，按 SSE 帧格式解析（见下）。
   */
  private async ensureChannel(): Promise<void> {
    // if (!this.threadId) return                                // 草稿态守卫（含 connect() 路径）
    // if (this.channel 存在且未 abort) { await this.channel.ready; return }   // 已开 → 等待就绪（幂等）
    // controller = new AbortController()
    // ready = 新的 Promise（openStream 收到首帧时 resolve；失败/重连时重建）
    // this.channel = { controller, retryCount: 0, ready, terminalReceived: false }
    // void this.openStream(controller)                          // 异步开流
    // await withTimeout(this.channel.ready, CHANNEL_READY_TIMEOUT_MS)  // 默认 5s；超时放行（事件丢失由终态拉历史兜底）
  }

  /**
   * 流主体循环：读帧 → 解析 → 分发；流结束/异常 → 重连判定。
   * 重连判定（区分「终态关闭」与「异常断开」）：
   *   - disposed：正常关闭，不重连
   *   - controller.signal.aborted：主动关闭（dispose/切会话），不重连
   *   - channel.terminalReceived 为 true：已收到 RUN_FINISHED / RUN_ERROR，后端按契约主动关流，
   *     EOF 属预期收尾，**不重连**（避免 run 结束后无限重开通道）；下一次 runAgent 的
   *     ensureChannel 会重建通道（terminalReceived 复位）
   *   - 其余（网络异常 / 服务重启）→ 指数退避重连（1s / 2s / 4s / … 上限 15s）
   */
  private async openStream(controller: AbortController): Promise<void> {
    // try {
    //   resp = await fetch(chatApi.chatStreamUrl(this.threadId), { headers, signal: controller.signal })
    //   !resp.ok → throw new Error(`/chat/stream ${resp.status}`)
    //   reader 循环：
    //     buffer += decoder.decode(chunk, { stream: true })
    //     while 帧边界存在（\n\n 分隔）→ 取一帧 → parseSseFrame(frame) → dispatch(event)
    //     收到**首帧**（任意 data 帧，含订阅就绪 RAW 事件）→ 若 ready 未 resolve 则 resolve（通道就绪握手）
    // } catch (e) {
    //   if (controller.signal.aborted || disposed) return                       // 正常关闭
    //   if (this.channel?.terminalReceived) return                              // 终态后 EOF，不重连
    //   scheduleReconnect()  // 指数退避后重建通道（新 controller + 新 ready + terminalReceived=false）
    // }
  }

  // ── 私有：SSE 解析 ──

  /** 解析单帧：只取 data: 行；忽略注释行（: keepalive）与 id:/event: 行；返回 data 载荷字符串或 null */
  private parseSseFrame(frame: string): string | null {
    // 按行拆分 → filter(以 'data:' 开头) → slice(5).trimStart() → 多行 data 以 \n 拼接
    // 无 data 行（纯注释/心跳）→ null
  }

  // ── 私有：分发 ──

  /**
   * raw AG-UI 事件 → 归一化 payload → 分发到 subscriber。
   * 未知事件类型（STATE_*/ACTIVITY_*/RAW/CUSTOM 等）与「订阅就绪 RAW 事件」→ 静默忽略。
   * subscriber 为 null（无活跃 run，含 attach 阶段的孤儿事件）→ 直接丢弃。
   */
  private dispatch(raw: RawAgUiEvent): void {
    // if (!this.subscriber) return
    // switch (raw.type) {
    //   case 'RUN_STARTED':     isRunning=true; subscriber.onRunStartedEvent?.({ runId: str(raw.runId) }); break
    //   case 'RUN_FINISHED':    isRunning=false; markTerminal();        // terminalReceived = true（终态关流信号）
    //                           subscriber.onRunFinishedEvent?.({ runId, outcome: parseOutcome(raw.outcome) }); break
    //   case 'RUN_ERROR':       isRunning=false; markTerminal();
    //                           subscriber.onRunErrorEvent?.({ runId, message: str(raw.message) }); break
    //   case 'TEXT_MESSAGE_START':     onTextMessageStartedEvent?.({ messageId: str(raw.messageId) }); break
    //   case 'TEXT_MESSAGE_CONTENT':   onTextMessageContentEvent?.({ messageId, delta: str(raw.delta) }); break
    //   case 'TEXT_MESSAGE_END':       onTextMessageEndEvent?.({ messageId, ...(raw.textMessageBuffer ? { textMessageBuffer } : {}) }); break
    //   case 'REASONING_MESSAGE_START': onReasoningMessageStartedEvent?.({ messageId }); break
    //   case 'REASONING_MESSAGE_CONTENT': onReasoningMessageContentEvent?.({ messageId, delta }); break
    //   case 'REASONING_MESSAGE_END': onReasoningMessageEndEvent?.({ messageId, ...(raw.reasoningMessageBuffer ? { reasoningMessageBuffer } : {}) }); break
    //   case 'TOOL_CALL_START': onToolCallStartedEvent?.({ toolCallId, toolCallName }); break
    //   case 'TOOL_CALL_END':   onToolCallEndEvent?.({ toolCallId, toolCallName, toolCallArgs: obj(raw.toolCallArgs ?? {}) }); break
    //   case 'TOOL_CALL_RESULT': onToolCallResultEvent?.({ toolCallId, content: str(raw.content), isError: !!raw.isError }); break
    //   case 'STEP_STARTED': onStepStartedEvent?.({ stepId, stepName }); break
    //   case 'STEP_FINISHED': onStepFinishedEvent?.({ stepId, stepName }); break
    //   default: /* STATE_*/ACTIVITY_*/RAW/CUSTOM → 忽略（不报错） */
    // }
    // 注意：字段收窄一律用 typeof 守卫（如 typeof raw.runId === 'string'），禁止 as any / as unknown as
  }

  /** 解析 RUN_FINISHED.outcome（ag-ui 标准：{ type: 'success' } | { type: 'interrupt', interrupts }），逐字段守卫收窄 */
  private parseOutcome(raw: unknown): RunOutcome {
    // if (!isObject(raw)) return { type: 'success' }        // 缺省按 success（防御）
    // if (raw.type === 'interrupt') return { type: 'interrupt', interrupts: Array.isArray(raw.interrupts) ? raw.interrupts.filter(isInterruptGuard) : [] }
    // return { type: 'success' }
  }

  /** 类型守卫：raw interrupt 对象 → AgentInterrupt（逐字段 typeof 收窄） */
  private isInterruptGuard(raw: unknown): raw is AgentInterrupt {
    // return isObject(raw) && typeof raw.id === 'string'
  }

  /** 组装 RunAgentInput（对齐 openapi RunAgentInput：threadId + messages + runParameters 透传）。
   *  messages 需映射为 openapi AguiMessage 最小结构 `{ role, content }`（后端仅取末条 user 消息作为 input、
   *  完整历史从 DB 加载，多余字段无意义且可能破坏 serde 契约），剥离 AgentMessage 的 id/name/toolCallId。 */
  private buildRunAgentInput(
    threadId: string,
    messages: AgentMessage[],
    parameters: RunAgentParameters,
  ): Record<string, unknown> {
    // return {
    //   threadId,
    //   messages: messages.map((m) => ({ role: m.role, content: m.content ?? null })),   // AguiMessage 最小结构
    //   ...(parameters.runId ? { runId: parameters.runId } : {}),
    //   ...(parameters.parentRunId ? { parentRunId: parameters.parentRunId } : {}),
    //   ...(parameters.resume ? { resume: parameters.resume } : {}),        // resume 模式（ADR-005）
    //   ...(parameters.tools ? { tools: parameters.tools } : {}),
    //   ...(parameters.context ? { context: parameters.context } : {}),
    //   ...(parameters.forwardedProps ? { forwardedProps: parameters.forwardedProps } : {}),
    // }
  }
}

export { ChatAgent };
export type { ChatAgentOptions };
```

---

## 调用关系

```
services/chat-agent.ts
  ├──► apis/chat（chatRunUrl / chatStreamUrl / chatStopUrl）
  ├──► schemas/agent（表面 + payload 类型）
  └──► schemas/chat（ChatAcceptResponse / ChatStopResponse / Conversation 类型）

组件侧
  └──► FAiChat（hook）→ agent.connect() / agent.runAgent(params, subscriber) / agent.abortRun() / agent.dispose()
```

```
通道时序（现有会话，首次发送）：
  mount: agent.connect() ─► GET /chat/stream?conversation_id=xxx（attach，事件暂无人订阅 → 丢弃）
  send:  agent.runAgent(params, sub)
           ├─ ensureThreadId（已有 → 跳过）
           ├─ ensureChannel（已开 → await ready：等订阅就绪 RAW 事件）
           └─ POST /chat {threadId, messages→AguiMessage[], ...} → ChatAcceptResponse（受理）
  后端    ─► 同一条 GET 通道推送 RUN_STARTED / TEXT_MESSAGE_* / RUN_FINISHED … → dispatch(subscriber)
  终态    ─► RUN_FINISHED/RUN_ERROR → terminalReceived=true → 后端按契约关流 → EOF 不重连

通道时序（新会话首条消息，草稿态）：
  send:  agent.runAgent(params, sub)
           ├─ ensureThreadId（threadId=null → createConversation() → onConversationCreated(conv)）
           ├─ ensureChannel（开 GET /chat/stream?conversation_id=新id → await ready）
           └─ POST /chat …（受理）

断线重连（仅限 run 进行中）：
  通道异常/EOF 且 !terminalReceived → 指数退避重开 GET；期间丢失的 delta 不重放
    → hook 侧防御机制静默丢弃孤儿增量
  终态后 EOF（terminalReceived）→ 不重连；下一次 runAgent 的 ensureChannel 重建通道
```

---

## 设计要点

1. **subscriber 是「当前活跃 run」的订阅者**：`runAgent` 注册、`RUN_FINISHED/RUN_ERROR` 后保留但 `isRunning=false`、`abortRun/dispose` 清空。无订阅者时通道事件在 agent 层即丢弃——这正好承接「attach 阶段进行中 run 的孤儿事件」（用户决策：不补发，静默丢弃）。
2. **`CONTENT` 给原始 `delta`**：不再做任何 buffer 累积（那是 @ag-ui/client apply 层的事，ADR-006 负面后果已消除该怪癖）；累积职责在 hook（步骤 06）。
3. **`END` 的 `textMessageBuffer` 做成可选**：raw 协议 TEXT_MESSAGE_END 通常只带 messageId；若后端透传携带完整 buffer 则转发，hook 用于兜底补齐断线丢失的 delta。
4. **重连不上报错**：通道断开是常态（网络/服务重启），指数退避自动恢复，不打扰用户；真正的「发送失败」才经 runAgent reject 上抛。**重连仅发生在 run 进行中**（`!terminalReceived`）——终态后后端按 openapi 契约主动关流，EOF 属预期收尾，无限重连只会制造无意义请求。
5. **字段收窄用 typeof 守卫**：raw 事件是 `Record<string, unknown>`，全部分发字段经守卫收窄，遵守 coding-rule §3（禁 as any / as unknown as）。
6. **不掺业务**：惰性建会话经 `createConversation` 注入（步骤 04 由 services/chat.ts 提供默认实现），避免 ChatAgent 反向依赖业务编排产生循环 import。
7. **通道就绪握手（openapi 订阅就绪 RAW 事件）**：POST 前必须 await 通道 `ready`（收到首帧=订阅就绪 RAW 事件）。原因：GET 通道与 POST 是两条独立连接，若 POST 先于通道建立完成，后端推送的早期事件将因无人订阅而丢失且**不补发**（openapi 定案）；握手保证「先建订阅、再触发 run」，事件零丢失。就绪等待加超时兜底（如 5s，超时放行 POST——事件丢失可由终态拉历史兜底，见补充决策 4）。
8. **草稿态通道守卫**：`connect()`/`ensureChannel()` 在 `threadId=null` 时直接跳过——openapi `GET /chat/stream` 的 `conversation_id` 必填（缺失 400 / 非数字 422），通道只能 attach 已存在会话；草稿态在首次 `runAgent` 的 `ensureThreadId` 拿到 id 后才开通道。
9. **`abortRun` 返回 `ChatStopResponse`**：openapi 定案 `POST /chat/stop` 响应 `status ∈ accepted | waiting_hint | noop`——hook 需据此区分「已停止（置 cancelled）」与「waiting_hint（ask_user 挂起中，提示走 resume，不置 cancelled）」（ADR-025 / ADR-005 衔接）。
10. **`messages` 发送前映射 AguiMessage 最小结构**：openapi `RunAgentInput.messages` 为 `AguiMessage{role, content}`（后端仅取末条 user 消息为 input，完整历史从 DB 加载）；剥离 `AgentMessage` 的 id/name/toolCallId，避免多余字段污染契约。
11. **`runId` 仅为客户端 hint**：openapi 定案「agent 实际 runId 由 sink 分配，此值仅存储为 hint」——前端不得假设事件 runId 与传入 runId 一致；runId 守卫（步骤 06）一律以**事件内 runId** 为准，不依赖前端传入值。
