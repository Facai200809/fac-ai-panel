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
// @ag-ui/core 类型在 services 解析层落地（ADR-006 决策 2「保留为类型依赖」）：
// - RunAgentInput：buildRunAgentInput 的返回体类型标注（openapi RunAgentInput 契约对齐，避免 Record<string, unknown> 失去类型约束）
// - EventType：raw 事件 type 字段用枚举常量而非魔法字符串（与 EventSchema 判别联合对齐）
import type { RunAgentInput } from '@ag-ui/core';
import { EventType } from '@ag-ui/core';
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

class ChatAgent implements ChatAgentSurface {
  threadId: string | null;
  messages: AgentMessage[] = [];
  isRunning = false;

  private options: ChatAgentOptions;
  private subscriber: AgentSubscriber | null = null; // 当前活跃 run 的订阅者；无订阅者时事件直接丢弃
  private channel: StreamChannel | null = null;
  private toolCalls = new Map<string, ToolCallAccumulator>(); // toolCallId → 累积（工具参数，见 ToolCallAccumulator）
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
    //    POST 带 AbortController 超时（对齐 apis/base.ts axios 缺省 30s，见设计要点 15）
    // 5. POST 成功 → 返回受理响应；非 2xx → throw new Error(消息)
    // 6. 任一步骤失败（建会话/开通道/POST 均可能）→ 复位 isRunning=false 并清 toolCalls
    //    （避免失败后残留活跃态导致 abortRun/发送守卫误判；hook 侧 catch 已把占位消息置 failed，见步骤 06）
    //    ⚠️ 不清 subscriber：保留被动订阅（attach 实时回显不因一次 POST 失败而中断——
    //    e.g. 422 running 被拒时该会话仍可能有进行中 run，其后续事件应继续回显；hook 侧已清
    //    assistantMessageIdRef，后续事件经防御模型处理）。abortRun/dispose 才清 subscriber。
  }

  /**
   * 协作式停止：POST /chat/stop（幂等，ADR-025）。返回 ChatStopResponse 供 hook 消费
   * （accepted=已写入取消标志 / waiting_hint=ask_user 挂起提示走 resume / noop=无运行中 run）。
   * 停止分发后续事件，保住 hook 的 cancelled 态。
   */
  async abortRun(): Promise<ChatStopResponse> {
    // 1. subscriber = null（不再把停止后的事件喂给 hook）；toolCalls.clear()（清理本 run 工具累积）
    // 2. isRunning = false
    // 3. threadId 存在 → POST /chat/stop → 返回解析后的 ChatStopResponse
    //    （waiting_hint 时调用方（hook）应保持 waiting 态并提示，不置 cancelled——见步骤 06）
    // 4. threadId 为 null（草稿态从未建会话，无 run 可停）→ 直接返回 { status: 'noop', message: '无运行中的 run' }
    //    （与「无运行中 run」语义一致，hook 按 noop 收口置 cancelled）
    // 5. 请求失败（网络/非 2xx）→ 静默返回 { status: 'noop', message: '停止请求失败' }
    //    （停止是 best-effort，后端幂等；错误不打断 UI 已置的 cancelled 态）
  }

  /** 打开 GET 通道（组件挂载时 attach 该会话事件流，含进行中 run；切会话经 key 重挂载 = 新 agent = 新通道）。草稿态（threadId=null）跳过——通道只能 attach 已存在会话。 */
  connect(): void {
    this.ensureChannel();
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
    // if (this.channel 存在且未 abort 且 !closed 且 !terminalReceived) {
    //   await this.channel.ready; return                        // 已开 → 等待就绪（幂等）
    // }
    // 已断（closed）或已终态关闭（terminalReceived）→ 先 abort 旧 controller 再开新通道（新 ready / terminalReceived=false / closed=false）
    // controller = new AbortController()
    // ready = 新的 Promise（openStream 收到首帧时 resolve；失败/重连时重建）
    // this.channel = { controller, retryCount: 0, ready, terminalReceived: false, closed: false }
    // void this.openStream(controller)                          // 异步开流
    // await withTimeout(this.channel.ready, CHANNEL_READY_TIMEOUT_MS)  // 默认 5s；超时放行（事件丢失由终态拉历史兜底）
  }

  /**
   * 流主体循环：读帧 → 解析 → 分发；流结束/异常 → 重连判定。
   * 重连判定（区分「终态关闭」「attach 无 run 进行」「异常断开」；重连前提 = 有消费方 + 有进行中 run + 未终态）：
   *   - disposed：正常关闭，不重连
   *   - controller.signal.aborted：主动关闭（dispose/切会话），不重连
   *   - channel.terminalReceived 为 true：已收到 RUN_FINISHED / RUN_ERROR，后端按契约主动关流，
   *     EOF 属预期收尾，**不重连**（避免 run 结束后无限重开通道）；下一次 runAgent 的
   *     ensureChannel 会重建通道（terminalReceived 复位）
   *   - **subscriber 为 null（dispose / abortRun 之后）：不重连**——无消费方时事件本就丢弃，
   *     重连无收益；下一次 runAgent 的 ensureChannel 按 closed 判定重开通道，事件零丢失
   *   - **!isRunning（attach 阶段未收到任何 run 进行证据）：不重连**——attach 到「无进行中 run /
   *     已结束」会话时后端可能立即关流（无事件可发），此时重连会死循环；无 STARTED 类事件 =
   *     无 run 活跃，EOF 属空闲关流。attach 到进行中 run 时 RUN_STARTED 或消息级 STARTED
   *     会将 isRunning 置位（见 dispatch），此后 EOF 才走重连（实时回显期间断线可恢复）
   *   - 其余（run 进行中网络异常 / 服务重启）→ 指数退避重连（1s / 2s / 4s / … 上限 15s）
   */
  private async openStream(controller: AbortController): Promise<void> {
    // try {
    //   resp = await fetch(chatApi.chatStreamUrl(this.threadId), { headers, signal: controller.signal })
    //   !resp.ok → throw new Error(`/chat/stream ${resp.status}`)
    //   reader 循环：
    //     buffer += decoder.decode(chunk, { stream: true })
    //     while 帧边界存在（\n\n 分隔，兼容 \r\n\r\n）→ 取一帧 → parseSseFrame(frame)
    //       → data 载荷 JSON.parse → 失败（非 JSON 帧/注释帧）→ 忽略该帧继续（防御，不打断流）
    //       → 收到**首帧**（任意 data 帧，含订阅就绪 RAW 事件）→ 若 ready 未 resolve 则 resolve（通道就绪握手）
    // } catch (e) {
    //   if (controller.signal.aborted || disposed) return                       // 正常关闭
    //   if (this.channel?.terminalReceived) return                              // 终态后 EOF，不重连
    //   if (!this.subscriber) return                                            // dispose/abortRun 后无消费方，不重连（见上）
    //   if (!this.isRunning) return                                             // attach 阶段无 run 进行证据，不重连（防死循环）
    //   scheduleReconnect()  // 指数退避后重建通道（新 controller + 新 ready + terminalReceived=false + closed=false）
    // } finally {
    //   // 流结束标记（EOF / 异常 / abort 均置位）——ensureChannel 据此判定「已断」，
    //   // 避免后续 runAgent 在已关闭的通道上直接 POST（事件全丢）
    //   if (this.channel?.controller === controller) this.channel.closed = true
    // }
  }

  // ── 私有：SSE 解析 ──

  /**
   * 解析单帧：只取 data: 行；忽略注释行（: keepalive）与 id:/event: 行；返回 data 载荷字符串或 null。
   * 兼容 SSE 标准行分隔（\r\n 与 \n 均合法，按行 trim 掉尾部 \r）；多行 data 以 \n 拼接。
   */
  private parseSseFrame(frame: string): string | null {
    // 按行拆分（兼容 \r\n / \n）→ filter(以 'data:' 开头) → slice(5).trimStart() → 多行 data 以 \n 拼接
    // 无 data 行（纯注释/心跳）→ null
  }

  // ── 私有：分发 ──

  /**
   * raw AG-UI 事件 → 归一化 payload → 分发到 subscriber。
   * 未知事件类型（STATE_*/ACTIVITY_*/RAW/CUSTOM/TOOL_CALL_CHUNK 等）与「订阅就绪 RAW 事件」→ 静默忽略。
   * subscriber 为 null（dispose / abortRun 之后）→ 直接丢弃；attach 阶段 hook 已注册被动 subscriber（setSubscriber），
   * 事件进入防御式增量模型（实时回显），不再整体丢弃。
   * 工具调用参数经本层累积：TOOL_CALL_START 记 name、TOOL_CALL_ARGS 拼 delta、TOOL_CALL_END JSON.parse 后分发。
   */
  private dispatch(raw: RawAgUiEvent): void {
    // 终态事件先于 subscriber 守卫处理：无论有无订阅者都复位 isRunning 并记录 terminalReceived——
    // 否则 attach 阶段 / abortRun 之后到达的 RUN_FINISHED/RUN_ERROR 被丢弃，terminalReceived 永不置位，
    // 后端按契约关流后的 EOF 会被误判为「异常断开」而重连（与「终态后不重连」意图相悖，见设计要点 4）
    // if (raw.type === 'RUN_FINISHED' || raw.type === 'RUN_ERROR') {
    //   this.isRunning = false; this.markTerminal(); this.toolCalls.clear();  // 终态清理本 run 工具累积（与 hook 清 buffer 对称）
    // }
    // if (!this.subscriber) return
    // switch (raw.type) {
    //   case 'RUN_STARTED':     this.isRunning = true; subscriber.onRunStartedEvent?.({ runId: str(raw.runId) }); break
    //   case 'TEXT_MESSAGE_START':
    //   case 'REASONING_MESSAGE_START':
    //   case 'TOOL_CALL_START':
    //     // 消息/工具级 STARTED 事件同样证明 run 活跃（attach 场景 RUN_STARTED 可能已丢，后端不补发）——
    //     // 置位 isRunning，使「attach 实时回显期间断线」也能按重连条件恢复（见 openStream 重连判定）
    //     this.isRunning = true; …（各自分发，见下）
    //   case 'RUN_FINISHED':    subscriber.onRunFinishedEvent?.({ runId, outcome: parseOutcome(raw.outcome) }); break
    //   case 'RUN_ERROR':       // 协议 RUN_ERROR 仅保证 message/code，runId 属 passthrough——有则带、无则省略（hook 守卫见步骤 06）
    //                           subscriber.onRunErrorEvent?.({ ...(typeof raw.runId === 'string' ? { runId: raw.runId } : {}),
    //                                                           ...(typeof raw.message === 'string' ? { message: raw.message } : {}) }); break
    //   case 'TEXT_MESSAGE_START':     this.isRunning = true; onTextMessageStartedEvent?.({ messageId: str(raw.messageId) }); break
    //   case 'TEXT_MESSAGE_CONTENT':   onTextMessageContentEvent?.({ messageId, delta: str(raw.delta) }); break
    //   case 'TEXT_MESSAGE_END':       onTextMessageEndEvent?.({ messageId, ...(raw.textMessageBuffer ? { textMessageBuffer: str(raw.textMessageBuffer) } : {}) }); break
    //   case 'REASONING_MESSAGE_START': this.isRunning = true; onReasoningMessageStartedEvent?.({ messageId }); break
    //   case 'REASONING_MESSAGE_CONTENT': onReasoningMessageContentEvent?.({ messageId, delta }); break
    //   case 'REASONING_MESSAGE_END': onReasoningMessageEndEvent?.({ messageId, ...(raw.reasoningMessageBuffer ? { reasoningMessageBuffer: str(raw.reasoningMessageBuffer) } : {}) }); break
    //   case 'TOOL_CALL_START':  this.isRunning = true;
    //                           toolCalls.set(str(raw.toolCallId), { toolCallName: str(raw.toolCallName), argsDeltas: [] });
    //                           subscriber.onToolCallStartedEvent?.({ toolCallId, toolCallName }); break
    //   case 'TOOL_CALL_ARGS':  acc = toolCalls.get(str(raw.toolCallId)); if (acc) acc.argsDeltas.push(str(raw.delta)); break
    //                           // 仅累积，不分发（参数是 JSON 字符串片段，UI 在 END 才需要完整对象）
    //   case 'TOOL_CALL_END':   acc = toolCalls.get(str(raw.toolCallId)); toolCalls.delete(str(raw.toolCallId));
    //                           if (!acc) break;                      // 孤儿 END（未收到过 START）→ 丢弃
    //                           subscriber.onToolCallEndEvent?.({ toolCallId, toolCallName: acc.toolCallName,
    //                             toolCallArgs: parseToolCallArgs(acc.argsDeltas) }); break
    //   case 'TOOL_CALL_RESULT': onToolCallResultEvent?.({ toolCallId: str(raw.toolCallId), content: str(raw.content),
    //                                                       ...(typeof raw.isError === 'boolean' ? { isError: raw.isError } : {}) }); break
    //   case 'STEP_STARTED': onStepStartedEvent?.({ stepName: str(raw.stepName) }); break   // 协议仅 stepName，无 stepId
    //   case 'STEP_FINISHED': onStepFinishedEvent?.({ stepName: str(raw.stepName) }); break
    //   default: /* STATE_*/ACTIVITY_*/RAW/CUSTOM/TOOL_CALL_CHUNK → 忽略（不报错） */
    // }
    // 注意：字段收窄一律用 typeof 守卫（如 typeof raw.runId === 'string'），禁止 as any / as unknown as
  }

  /** 拼接 TOOL_CALL_ARGS delta 并 JSON.parse；解析失败（非 JSON / 空）兜底为 {}（防御，不打断分发） */
  private parseToolCallArgs(argsDeltas: string[]): Record<string, unknown> {
    // const joined = argsDeltas.join('')
    // if (!joined) return {}
    // try { const parsed: unknown = JSON.parse(joined); return isObject(parsed) ? parsed : {} }
    // catch { return {} }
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
   *  完整历史从 DB 加载，多余字段无意义且可能破坏 serde 契约），剥离 AgentMessage 的 id/name/toolCallId。
   *  返回体直接以 @ag-ui/core 的 RunAgentInput 类型标注（ADR-006 决策 2「@ag-ui/core 保留为类型依赖」的落地验收点，
   *  见设计要点 17）；若实现时类型标注与 openapi 字段可选性冲突，以 openapi.yaml 为准。 */
  private buildRunAgentInput(
    threadId: string,
    messages: AgentMessage[],
    parameters: RunAgentParameters,
  ): RunAgentInput {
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
通道时序（现有会话，attach 实时回显 + 首次发送）：
  mount: agent.connect() ─► GET /chat/stream?conversation_id=xxx（attach）
         agent.setSubscriber(hookSubscriber) ── 被动订阅注册（用户决策 2026-08-18：实时回显）
         进行中 run 的后续事件 → dispatch(被动 subscriber) → hook 防御式增量模型（START 建项 / 孤儿 delta 丢弃）
  send:  agent.runAgent(params, sub)（覆写 subscriber）
           ├─ ensureThreadId（已有 → 跳过）
           ├─ ensureChannel（已开 → await ready：等订阅就绪 RAW 事件）
           └─ POST /chat {threadId, messages→AguiMessage[], ...} → ChatAcceptResponse（受理）
  后端    ─► 同一条 GET 通道推送 RUN_STARTED / TEXT_MESSAGE_* / RUN_FINISHED … → dispatch(subscriber)
  终态    ─► RUN_FINISHED/RUN_ERROR → terminalReceived=true → 后端按契约关流 → EOF 不重连
  收敛    ─► hook onRunFinished → pages 拉历史 → syncedMessages 整体替换（补充决策 4）

通道时序（新会话首条消息，草稿态）：
  send:  agent.runAgent(params, sub)
           ├─ ensureThreadId（threadId=null → createConversation() → onConversationCreated(conv)）
           ├─ ensureChannel（开 GET /chat/stream?conversation_id=新id → await ready）
           └─ POST /chat …（受理）

断线重连（仅限 run 进行中且有消费方：subscriber 非空 && isRunning && !terminalReceived）：
  通道异常/EOF → 指数退避重开 GET；期间丢失的 delta 不重放 → hook 侧防御机制静默丢弃孤儿增量
  终态后 EOF（terminalReceived）→ 不重连；下一次 runAgent 的 ensureChannel 重建通道
  attach 阶段：收到 RUN_STARTED / 消息级 STARTED（isRunning=true）后 EOF → 重连（实时回显可恢复）；
    未收到任何 run 进行证据（isRunning=false）EOF → 不重连（attach 到空闲/已结束会话，防死循环）；
    发送时 ensureChannel 按 closed 判定重开
  abortRun 之后（subscriber=null）EOF → 不重连
```

---

## 设计要点

1. **subscriber 是「当前消费方」**：`runAgent` 注册（run 级）、`setSubscriber` 被动注册（attach 实时回显，用户决策 2026-08-18）、`RUN_FINISHED/RUN_ERROR` 后保留但 `isRunning=false`、`abortRun/dispose` 清空。attach 阶段 hook 已注册被动 subscriber，通道事件**不再整体丢弃**，而是进入防御式增量模型（START 建项 / 孤儿 delta 丢弃 / 终态触发 `onRunFinished` 拉历史收敛）；subscriber 为 null 仅出现在 `dispose` / `abortRun` 之后。**注意终态标记不受订阅者守卫影响**：`RUN_FINISHED/RUN_ERROR` 无论有无订阅者都先复位 `isRunning` 并记录 `terminalReceived`（见设计要点 4），否则 attach/停止后到达的终态事件被丢弃会引发重连死循环。
2. **`CONTENT` 给原始 `delta`**：不再做任何 buffer 累积（那是 @ag-ui/client apply 层的事，ADR-006 负面后果已消除该怪癖）；累积职责在 hook（步骤 06）。
3. **`END` 的 `textMessageBuffer` 做成可选**：raw 协议 TEXT_MESSAGE_END 通常只带 messageId；若后端透传携带完整 buffer 则转发，hook 用于兜底补齐断线丢失的 delta。
4. **重连不上报错**：通道断开是常态（网络/服务重启），指数退避自动恢复，不打扰用户；真正的「发送失败」才经 runAgent reject 上抛。**重连前提 = 「有消费方 + 有进行中 run + 未终态」**（`subscriber` 非空 && `isRunning` && `!terminalReceived`）：
   - 终态后后端按 openapi 契约主动关流，EOF 属预期收尾，`terminalReceived=true` 时**不重连**（无限重连只会制造无意义请求）；
   - **attach 阶段未收到 run 进行证据（`isRunning=false`）EOF 不重连**——attach 到空闲/已结束会话时后端可能立即关流（无事件可发），重连会死循环；attach 到进行中 run 时 `RUN_STARTED` 或消息/工具级 `STARTED` 已把 `isRunning` 置位，此后 EOF 按正常重连条件处理（实时回显期间断线可恢复）；发送路径的 `ensureChannel` 按 `closed` 判定重开通道，事件零丢失；
   - `abortRun` 清空 subscriber 后到达的终态事件经「终态先于守卫处理」记录 `terminalReceived`，其后 EOF 同样不重连。
   - 通道对象维护 `closed` 标志（EOF/异常/abort 置位，重建时复位）：`ensureChannel` 据此区分「已开」与「已断」，避免在已关闭的通道上直接 POST 导致事件全丢。
5. **字段收窄用 typeof 守卫**：raw 事件是 `Record<string, unknown>`，全部分发字段经守卫收窄，遵守 coding-rule §3（禁 as any / as unknown as）。
6. **不掺业务**：惰性建会话经 `createConversation` 注入（步骤 04 由 services/chat.ts 提供默认实现），避免 ChatAgent 反向依赖业务编排产生循环 import。
7. **通道就绪握手（openapi 订阅就绪 RAW 事件）**：POST 前必须 await 通道 `ready`（收到首帧=订阅就绪 RAW 事件）。原因：GET 通道与 POST 是两条独立连接，若 POST 先于通道建立完成，后端推送的早期事件将因无人订阅而丢失且**不补发**（openapi 定案）；握手保证「先建订阅、再触发 run」，事件零丢失。就绪等待加超时兜底（如 5s，超时放行 POST——事件丢失可由终态拉历史兜底，见补充决策 4）。
8. **草稿态通道守卫**：`connect()`/`ensureChannel()` 在 `threadId=null` 时直接跳过——openapi `GET /chat/stream` 的 `conversation_id` 必填（缺失 400 / 非数字 422），通道只能 attach 已存在会话；草稿态在首次 `runAgent` 的 `ensureThreadId` 拿到 id 后才开通道。
9. **`abortRun` 返回 `ChatStopResponse`**：openapi 定案 `POST /chat/stop` 响应 `status ∈ accepted | waiting_hint | noop`——hook 需据此区分「已停止（置 cancelled）」与「waiting_hint（ask_user 挂起中，提示走 resume，不置 cancelled）」（ADR-025 / ADR-005 衔接）。
10. **`messages` 发送前映射 AguiMessage 最小结构**：openapi `RunAgentInput.messages` 为 `AguiMessage{role, content}`（后端仅取末条 user 消息为 input，完整历史从 DB 加载）；剥离 `AgentMessage` 的 id/name/toolCallId，避免多余字段污染契约。
11. **`runId` 仅为客户端 hint**：openapi 定案「agent 实际 runId 由 sink 分配，此值仅存储为 hint」——前端不得假设事件 runId 与传入 runId 一致；runId 守卫（步骤 06）一律以**事件内 runId** 为准，不依赖前端传入值。
12. **工具参数在 agent 层累积（TOOL_CALL_ARGS）**：`@ag-ui/core@0.0.57` 协议中工具参数以 `TOOL_CALL_ARGS` 事件逐段 JSON 字符串 delta 到达，`TOOL_CALL_END` **仅保证 `toolCallId`**（不内嵌 name/args，name 来自 `TOOL_CALL_START`）。现状代码的完整 args 是 `@ag-ui/client` 内部累积后提供的——自建 ChatAgent 必须自行完成「START 记 name → ARGS 拼 delta → END 时 JSON.parse」三步，否则工具调用渲染拿到空参数。这与「文本 delta 直发给 hook」不冲突：文本需要逐字增量渲染，工具参数是整块 JSON、只需在 END 时刻完整即可。
13. **`TOOL_CALL_ARGS` 不向 hook 分发**：参数片段对 UI 无中间价值（折叠面板只在 END 后展示完整参数），累积在 agent 层收口；`TOOL_CALL_CHUNK`（协议另一流的合并增量变体）归 default 忽略——后端若实际使用该变体，事件面会缺参数，届时以「工具参数缺失」为已知边界处理（见 README 已知边界），不提前为其建双通道。
14. **`RUN_ERROR` 的 runId 可选、`STEP_*` 只有 stepName**：协议 `RunErrorEventSchema` 仅保证 message/code（runId 属 passthrough），`Step*EventSchema` 仅保证 stepName（无 stepId）——payload 按协议实际字段声明（步骤 01 已对齐），hook 的 runId 守卫对缺失 runId 的 RUN_ERROR 直接放行（`runId && …` 短路，见步骤 06），步骤渲染只用 stepName（现状 renderer 已是该形态）。
15. **POST 发送侧超时与失败复位**：`POST /chat` 与 GET 通道是两条独立连接，POST 可能因网络/后端繁忙而长时间无响应——runAgent 的 fetch 需带 AbortController 超时（对齐 `apis/base.ts` axios 缺省 30s，超时后 abort 并 `throw new Error`），保证「受理失败」是可感知的、可上抛的（hook 置 failed，ADR-006 决策 1「发送侧超时与重试」）。任一步骤失败（建会话/开通道/POST）必须复位 `isRunning=false` + 清 subscriber，避免失败后残留活跃态导致后续 abortRun/发送守卫误判。
16. **SSE 帧解析的防御性**：后端事件流是第三方（axum SSE + AG-UI 透传），帧分隔可能为 `\n\n` 或 `\r\n\r\n`，行尾可能带 `\r`，data 载荷可能偶发非 JSON（注释帧/心跳/透传未知格式）——解析器须：① 帧边界与行拆分兼容两种换行；② 只取 `data:` 行、忽略 `: ` 注释与 `id:`/`event:` 行；③ JSON.parse 失败时**忽略该帧不抛错、不打断流**（单帧容错，避免一个脏帧杀死整个通道）。ready 握手以「收到任意首帧」为准（订阅就绪 RAW 事件也是 data 帧），不依赖解析成功。
17. **`@ag-ui/core` 类型必须在 services 层实际落地**（ADR-006 决策 2 的验收点）：`buildRunAgentInput` 的返回体直接用 `RunAgentInput` 类型标注（对齐 openapi，字段可选性由类型约束，取代 `Record<string, unknown>`）；`dispatch` 的 `raw.type` 对比用 `EventType` 枚举（`EventType.TOOL_CALL_END` 等）而非魔法字符串。若实现时发现类型标注与 openapi（`threadId`/`messages` 必填、其余可空）冲突，以 openapi.yaml 为准并修订类型使用方式——避免「package.json 声明了直接依赖但无任何 import」的死依赖。
