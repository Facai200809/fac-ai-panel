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
   * 发起 run/resume：保证 threadId → 保证通道 → POST 受理。返回 ChatAcceptResponse。
   * Promise 解析于「发送已受理」（两段式下 POST 只是触发信号，ADR-006 决策 1）；发送失败 reject。
   */
  async runAgent(parameters: RunAgentParameters, subscriber: AgentSubscriber): Promise<ChatAcceptResponse> {
    // 1. subscriber 注册为当前活跃订阅者；isRunning = true
    // 2. await this.ensureThreadId()              —— 草稿态首条消息：先建会话再发
    // 3. this.ensureChannel()                      —— 通道未开则开；已断则先关再重开
    // 4. 组装 RunAgentInput（见下方伪代码）并 POST /chat
    // 5. POST 成功 → 返回受理响应；非 2xx → throw new Error(消息)
  }

  /**
   * 协作式停止：POST /chat/stop（幂等）。停止分发后续事件，保住 hook 的 cancelled 态。
   */
  async abortRun(): Promise<void> {
    // 1. subscriber = null（不再把停止后的事件喂给 hook）
    // 2. isRunning = false
    // 3. threadId 存在 → POST /chat/stop；失败静默（停止是 best-effort，后端幂等）
  }

  /** 打开 GET 通道（组件挂载时 attach 该会话事件流，含进行中 run；切会话经 key 重挂载 = 新 agent = 新通道）。
   * 草稿态（threadId=null）为 no-op——通道在首次 runAgent 的 ensureThreadId 之后惰性打开，
   * 避免以 `conversation_id=null` 打无效请求（后端 parse i64 失败 422，见 ADR-006 决策 1 必填语义）。 */
  connect(): void {
    if (!this.threadId) return;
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
   * fetch GET chatStreamUrl(threadId)，headers { Authorization: Bearer token, Accept: text/event-stream }。
   * 经 response.body.getReader() 读流，TextDecoder 增量解码，按 SSE 帧格式解析（见下）。
   */
  private ensureChannel(): void {
    // if (!this.threadId) return                 // 草稿态守卫：通道惰性打开（connect 已复判；runAgent 侧 ensureThreadId 后必非空）
    // if (this.channel 存在且未 abort) return
    // controller = new AbortController()
    // void this.openStream(controller)
  }

  /**
   * 流主体循环：读帧 → 解析 → 分发；流结束/异常 → 若非 disposed 且 threadId 存在 → 指数退避重连。
   */
  private async openStream(controller: AbortController): Promise<void> {
    // try {
    //   resp = await fetch(chatApi.chatStreamUrl(this.threadId), { headers, signal: controller.signal })
    //   !resp.ok → throw new Error(`/chat/stream ${resp.status}`)
    //   reader 循环：
    //     buffer += decoder.decode(chunk, { stream: true })
    //     while 帧边界存在（\n\n 分隔）→ 取一帧 → parseSseFrame(frame) → dispatch(event)
    // } catch (e) {
    //   若 controller.signal.aborted || disposed → return（正常关闭）
    //   否则 → scheduleReconnect()（指数退避：1s / 2s / 4s / … 上限 15s，超限按 15s 继续）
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
    //   case 'RUN_STARTED':     this.subscriber.onRunStartedEvent?.({ runId: str(raw.runId) }); break
    //   case 'RUN_FINISHED':    isRunning=false; subscriber.onRunFinishedEvent?.({ runId, outcome }); break
    //   case 'RUN_ERROR':       isRunning=false; subscriber.onRunErrorEvent?.({ runId, message }); break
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

  /** 组装 RunAgentInput（对齐 ag-ui prepareRunAgentInput 子集：threadId + messages + runParameters 透传） */
  private buildRunAgentInput(
    threadId: string,
    messages: AgentMessage[],
    parameters: RunAgentParameters,
  ): Record<string, unknown> {
    // return {
    //   threadId,
    //   messages,                                   // hook 已经 addMessage/setMessages 注入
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
           ├─ ensureChannel（已开 → 跳过）
           └─ POST /chat {threadId, messages, ...} → ChatAcceptResponse（受理）
  后端    ─► 同一条 GET 通道推送 RUN_STARTED / TEXT_MESSAGE_* / RUN_FINISHED … → dispatch(subscriber)

通道时序（新会话首条消息，草稿态）：
  mount: agent.connect() ─► threadId=null → no-op（不开通道；草稿挂载零网络请求）
  send:  agent.runAgent(params, sub)
           ├─ ensureThreadId（threadId=null → createConversation() → onConversationCreated(conv) → threadId=新id）
           ├─ ensureChannel（现以新 id 开 GET /chat/stream?conversation_id=新id）
           └─ POST /chat …（受理）

断线重连：
  通道异常/EOF → 指数退避重开 GET；期间丢失的 delta 不重放 → hook 侧防御机制静默丢弃孤儿增量
```

---

## 设计要点

1. **subscriber 是「当前活跃 run」的订阅者**：`runAgent` 注册、`RUN_FINISHED/RUN_ERROR` 后保留但 `isRunning=false`、`abortRun/dispose` 清空。无订阅者时通道事件在 agent 层即丢弃——这正好承接「attach 阶段进行中 run 的孤儿事件」（用户决策：不补发，静默丢弃）。
2. **通道惰性打开（草稿态守卫）**：`connect`/`ensureChannel` 在 `threadId` 为 null 时 no-op；现有会话挂载即 attach，草稿态挂载零网络请求，通道统一在首次 `runAgent` 的 `ensureThreadId` 之后以真实 conversation_id 打开——彻底避免以 `conversation_id=null` 打无效请求触发后端 422（ADR-006 决策 1 必填语义）。
3. **`CONTENT` 给原始 `delta`**：不再做任何 buffer 累积（那是 @ag-ui/client apply 层的事，ADR-006 负面后果已消除该怪癖）；累积职责在 hook（步骤 06）。
4. **`END` 的 `textMessageBuffer` 做成可选**：raw 协议 TEXT_MESSAGE_END 通常只带 messageId；若后端透传携带完整 buffer 则转发，hook 用于兜底补齐断线丢失的 delta。
5. **重连不上报错**：通道断开是常态（网络/服务重启），指数退避自动恢复，不打扰用户；真正的「发送失败」才经 runAgent reject 上抛。
6. **字段收窄用 typeof 守卫**：raw 事件是 `Record<string, unknown>`，全部分发字段经守卫收窄，遵守 coding-rule §3（禁 as any / as unknown as）。
7. **不掺业务**：惰性建会话经 `createConversation` 注入（步骤 04 由 services/chat.ts 提供默认实现），避免 ChatAgent 反向依赖业务编排产生循环 import。
