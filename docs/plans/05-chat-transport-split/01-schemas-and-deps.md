# 步骤 01：schemas 类型扩展 + 依赖声明

> 文件：`src/schemas/agent.ts`（新增）、`src/schemas/chat.ts`（改造）、`package.json`、`.agents/pipeline.config.yaml`
> 依赖：无（叶子模块，一切的基础）

---

## 目标

建立两段式传输的类型基础：agent 表面 + subscriber 事件 payload（`schemas/agent.ts`）、POST /chat 受理与停止 DTO（`schemas/chat.ts`）；声明 `@ag-ui/core` 直接依赖、移除 `@ag-ui/client`；补齐 spec_mapping。

---

## 模块结构

```
src/schemas/agent.ts   [新增] agent 表面 / subscriber / 事件 payload（纯类型，零依赖）
src/schemas/chat.ts    [改造] 追加 ChatAcceptResponse / ChatStopInput / ChatStopResponse
package.json           [改造] dependencies 增 @ag-ui/core、删 @ag-ui/client
.agents/pipeline.config.yaml  [改造] spec_mapping 补 agent.ts / chat-agent.ts
```

---

## 核心定义

### 1. `src/schemas/agent.ts`（新增）

组件与 services 共享的「chat 传输表面」类型。**纯结构类型，不 import ag-ui / Semi / 任何上层**，是 subscriber 与 agent 表面的唯一事实源（ADR-006 决策 2：类型与运行时分离，ag-ui 类型仅留在 services 解析层对齐）。

```typescript
// agent 传输表面（两段式通道，ADR-006）
// 纯类型文件：只放 interface / type，不放函数与副作用（对齐 schemas 约定）

/** agent.messages 元素（对齐 ag-ui Message 的最小结构，组件侧不依赖 ag-ui 包） */
interface AgentMessage {
  id: string;
  role: 'user' | 'assistant' | 'system' | 'tool';
  content?: string;
  name?: string;
  toolCallId?: string;
}

/** runAgent 运行参数（对齐 ag-ui RunAgentParameters 子集：tools/context/forwardedProps/resume/血缘） */
interface RunAgentParameters {
  tools?: unknown[];
  context?: unknown[];
  forwardedProps?: Record<string, unknown>;
  runId?: string;
  parentRunId?: string;
  resume?: ResumeEntry[]; // 来自 schemas/chat（ADR-005）
}

/** 中断结构（对齐 ADR-005 interrupt 与 @ag-ui/core InterruptSchema：id/reason/message/toolCallId/metadata；metadata 为后端透传的 tool_use 参数） */
interface AgentInterrupt {
  id: string;
  reason?: string;
  message?: string;
  /** 协议 Interrupt 自带字段（= tool_use_id = call_id，与 id 语义一致，ADR-005 全链路贯通） */
  toolCallId?: string;
  metadata?: Record<string, unknown>;
}

/** run 终态 */
type RunOutcome = { type: 'success' } | { type: 'interrupt'; interrupts?: AgentInterrupt[] };

// ── 事件 payload（ChatAgent 从 raw AG-UI 事件归一化后按此分发）──
// 字段形状对齐 @ag-ui/core@0.0.57 的 EventSchema（yarn.lock 锁定版本，见步骤 03 设计要点 12）：
//   RUN_ERROR 不保证携带 runId（Schema 仅 message/code，runId 属 passthrough）→ runId 可选
//   STEP_STARTED/STEP_FINISHED 只带 stepName（无 stepId）→ payload 仅 stepName
//   TEXT_MESSAGE_END / REASONING_MESSAGE_END 的 *Buffer 字段属 passthrough，非协议必带 → 可选兜底
interface RunStartedPayload { runId: string; }
interface RunFinishedPayload { runId: string; outcome: RunOutcome; }
interface RunErrorPayload { runId?: string; message?: string; }
interface TextMessageStartedPayload { messageId: string; }
interface TextMessageContentPayload { messageId: string; delta: string; }
interface TextMessageEndPayload { messageId: string; textMessageBuffer?: string; } // passthrough，若后端携带则兜底
interface ReasoningMessageStartedPayload { messageId: string; }
interface ReasoningMessageContentPayload { messageId: string; delta: string; }
interface ReasoningMessageEndPayload { messageId: string; reasoningMessageBuffer?: string; } // passthrough，同上
interface ToolCallStartedPayload { toolCallId: string; toolCallName?: string; }
/** toolCallName/toolCallArgs 由 ChatAgent 累积 TOOL_CALL_ARGS delta 后补全（raw TOOL_CALL_END 仅带 toolCallId，见步骤 03） */
interface ToolCallEndPayload { toolCallId: string; toolCallName: string; toolCallArgs: Record<string, unknown>; }
interface ToolCallResultPayload { toolCallId: string; content: string; isError?: boolean; } // isError 属 passthrough，可选
interface StepStartedPayload { stepName: string; }
interface StepFinishedPayload { stepName: string; }

/** per-event subscriber（组件 hook 实现，ChatAgent 分发；语义：CONTENT 给原始 delta，不再给滞后 buffer） */
interface AgentSubscriber {
  onRunStartedEvent?(p: RunStartedPayload): void;
  onRunFinishedEvent?(p: RunFinishedPayload): void;
  onRunErrorEvent?(p: RunErrorPayload): void;
  onTextMessageStartedEvent?(p: TextMessageStartedPayload): void;
  onTextMessageContentEvent?(p: TextMessageContentPayload): void;
  onTextMessageEndEvent?(p: TextMessageEndPayload): void;
  onReasoningMessageStartedEvent?(p: ReasoningMessageStartedPayload): void;
  onReasoningMessageContentEvent?(p: ReasoningMessageContentPayload): void;
  onReasoningMessageEndEvent?(p: ReasoningMessageEndPayload): void;
  onToolCallStartedEvent?(p: ToolCallStartedPayload): void;
  onToolCallEndEvent?(p: ToolCallEndPayload): void;
  onToolCallResultEvent?(p: ToolCallResultPayload): void;
  onStepStartedEvent?(p: StepStartedPayload): void;
  onStepFinishedEvent?(p: StepFinishedPayload): void;
}

/** agent 表面（对外保持 FAiChat 已消费的形状，ADR-006 决策 3；connect/dispose 为通道生命周期补充） */
interface ChatAgentSurface {
  threadId: string | null;
  messages: AgentMessage[];
  isRunning: boolean;
  runAgent(parameters: RunAgentParameters, subscriber: AgentSubscriber): Promise<ChatAcceptResponse>; // 解析于 POST 受理，发送失败 reject
  abortRun(): Promise<ChatStopResponse>;  // POST /chat/stop（协作式停止，ADR-025）；返回受理语义供 hook 区分 waiting_hint
  connect(): void;                    // 打开 GET 通道（挂载时 attach 该会话事件流；草稿态 threadId=null 时跳过）
  /** 被动订阅注册（attach 阶段实时回显，用户决策 2026-08-18）：组件挂载时 hook 注册 subscriber，
   *  使 attach 期间到达的进行中 run 事件进入防御式增量模型（START 建项 / 孤儿 delta 丢弃 / 终态拉历史收敛），
   *  不再在 agent 层整体丢弃；runAgent 调用时被该 run 的 subscriber 覆盖；abortRun/dispose 清空 */
  setSubscriber(subscriber: AgentSubscriber | null): void;
  dispose(): void;                    // 关闭通道 + 清 subscriber（卸载清理，不 POST stop）
  addMessage(message: AgentMessage): void;
  setMessages(messages: AgentMessage[]): void;
}

export type { /* 上述全部类型 */ };
```

### 2. `src/schemas/chat.ts`（改造）

文件末尾导出区前追加三个 DTO（对齐 openapi `ChatAcceptResponse` / `ChatStopInput` / `ChatStopResponse`）与 **ReasoningBlock**（对齐 openapi `ContentBlock` 变体，用户决策 2026-08-18：终态历史刷新适配补 reasoning）：

```typescript
// ════════════════════════════════════════════
// 两段式传输 DTO（ADR-006 / ADR-026）
// ════════════════════════════════════════════

/** POST /chat 受理响应——job 入队确认（不再 SSE 升级）。字段字面量对齐 openapi ChatAcceptResponse 定案 */
interface ChatAcceptResponse {
  /** 会话 ID（雪花 ID，序列化为 string，ADR-015） */
  conversationId: string;
  /** 入队 job ID（雪花 ID，序列化为 string）——前端排障 / 追踪句柄 */
  jobId: string;
  /** 受理状态，恒 'accepted'（job 已入队） */
  status: 'accepted';
  /** 入队任务类型：'run'（正常发送）| 'resume'（中断恢复，ADR-005）——前端可据此渲染发送侧反馈 */
  jobType: 'run' | 'resume';
}

/** POST /chat/stop 请求体 */
interface ChatStopInput {
  /** 会话线程 ID（= conversation_id 十进制字符串） */
  threadId: string;
}

/** POST /chat/stop 响应（幂等，恒 200）。message 为明确提示文案，前端可直接展示 */
interface ChatStopResponse {
  /** 'accepted'（已写入取消标志）| 'waiting_hint'（ask_user 挂起提示走 resume）| 'noop'（无运行中 run） */
  status: 'accepted' | 'waiting_hint' | 'noop';
  message: string;
}

// ════════════════════════════════════════════
// ContentBlock 扩展（openapi ContentBlock oneOf，用户决策 2026-08-18）
// ════════════════════════════════════════════

/** 推理内容块（如 DeepSeek thinking mode 的 reasoning_content）。
 *  openapi：仅 Assistant 消息携带；JSONB tag = reasoning；多轮对话需原样回传。
 *  历史通道（adaptMessages）映射为 type:'reasoning' ContentItem 展示，与运行时 REASONING_MESSAGE_* 通道一致。 */
interface ReasoningBlock {
  type: 'reasoning';
  reasoning: string;
}
```

导出区追加 `ChatAcceptResponse` / `ChatStopInput` / `ChatStopResponse` / `ReasoningBlock`；并将 `ContentBlock` 判别联合扩展为 `TextBlock | ToolUseBlock | ToolResultBlock | ReasoningBlock`。

> ⚠️ openapi `ContentBlock` 还有 `artifact` 变体（`{ type: 'artifact'; path }`，产物文件，有 `GET /media/{conversation_id}/{path}` 下载接口）。**本期不加类型、不渲染**（用户决策：前端暂无产物渲染 UI，声明为已知边界）——`adaptMessages` 对未知 type 块天然跳过（现状 for 循环只匹配 text/tool_use/tool_result），不会崩；留待后续产物 UI 一并接入。

### 3. `package.json`

- `dependencies` 移除 `"@ag-ui/client": "^0.0.57"`
- `dependencies` 新增 `"@ag-ui/core": "^0.0.57"`（与 yarn.lock 现有传递版本同源，提升为直接依赖）

### 4. `.agents/pipeline.config.yaml`（spec_mapping 补充）

```yaml
  - source: "src/schemas/agent.ts"
    contract: "spec/f-ai-chat.md"
    desc: "agent 表面与事件 payload 类型契约"
  - source: "src/services/chat-agent.ts"
    contract: "spec/chat.md"
    desc: "ChatAgent 传输实现契约"
```

> 注：prefix 匹配按文件路径，「src/services/chat.ts」不是「src/services/chat-agent.ts」的前缀，必须显式新增，否则 contract_sync 会漏检。
> ⚠️ 这两条 entry 已在 fa1df5c 预置进 `.agents/pipeline.config.yaml`（与 spec/ 契约同期提交）——本步骤**只核对不新增**，确认条目存在且指向正确即可，避免重复追加。

---

## 调用关系

```
schemas/agent.ts（新叶子，零依赖）
  ├──► services/chat-agent.ts        （实现 ChatAgentSurface / 分发 AgentSubscriber payload）
  ├──► services/chat.ts              （createAgent 返回类型）
  ├──► components/f-ai-chat/types.ts （agent prop / runParameters / transformInput）
  ├──► components/f-ai-chat/use-ag-ui-chat.ts （subscriber 实现 / AgentMessage 构造）
  └──► components/f-ai-chat/ag-ui-adapter.ts （AgentInterrupt 取代 @ag-ui/core Interrupt）

schemas/chat.ts（既有叶子）
  └──► services/chat-agent.ts        （ChatAcceptResponse 返回 / RunAgentInput 组装依赖 AgentMessage）
```

---

## 设计要点

1. **事件 payload 独立于 ag-ui 包**：`schemas` 是叶子且 `chat.ts` 明确不 import ag-ui；subscriber 的 delta/messageId 语义由 `schemas/agent.ts` 自描述，raw 事件 → payload 的收窄归一化放在 services 层（ChatAgent），组件侧不再依赖 ag-ui 类型。ADR-006「保留 @ag-ui/core 类型」落在 services 解析层（RunAgentInput/Message 组装与类型对齐）。
2. **CONTENT 给原始 `delta` 而非滞后 buffer**：这是 ADR-006 负面后果的落地——client apply 层「buffer 滞后一个 delta」的怪癖随 @ag-ui/client 移除而消失，累积职责移交 hook（步骤 06），语义更直。
3. **新增 STARTED 回调**：防御机制需要「start → 建立内容项」事件，subscriber 必须显式订阅 `*_STARTED`（现状 hook 只处理 RUN_STARTED + CONTENT/END）。
4. **`connect/dispose` 补充进表面**：通道生命周期归 agent 层（ADR-006 决策 3），组件挂载 attach、卸载关闭，pages 不直连 SSE。
5. **`runAgent` 解析于 POST 受理**：两段式下 POST 仅「受理/失败」信号（ADR-006 决策 1），promise 语义从「run 结束」变为「发送受理」；run 的终态改由事件驱动。
6. **payload 字段形状以 `@ag-ui/core@0.0.57` 的 EventSchema 为准**（yarn.lock 已锁定该版本）：`STEP_*` 只带 `stepName`（协议无 stepId）、`RUN_ERROR` 不保证带 `runId`、`*_END` 的 `*Buffer` 字段为 passthrough 可选——payload 类型按协议实际字段声明，避免编码阶段为「协议不存在的字段」写守卫或误读。
7. **`setSubscriber` 支撑 attach 阶段实时回显**（用户决策 2026-08-18）：组件挂载时 hook 经 `connect()` 打开通道后调用 `setSubscriber(subscriber)` 注册被动订阅——attach 期间到达的进行中 run 事件（RUN_STARTED / TEXT_MESSAGE_* / RUN_FINISHED 等）不再被 agent 层整体丢弃，而是进入 hook 的防御式增量模型（START 建项、孤儿 delta 丢弃、终态触发 `onRunFinished` 拉历史收敛）。`runAgent(parameters, subscriber)` 内部同样覆写 subscriber（run 级订阅），`abortRun`/`dispose` 清空。该行为同时满足「attach 后终态有触发信号」，修复旧设计中「attach 期间 run 终态不上抛 hook、界面冻结到用户手动操作」的缺陷。
8. **ReasoningBlock 对齐 openapi ContentBlock**（用户决策 2026-08-18）：`MessageRecord.content` 现含 `reasoning` 变体（DeepSeek 思考），若不映射，每次 run 终态拉历史整体替换展示后思考内容消失。本步骤在 schemas 补齐类型；映射到 ContentItem 在步骤 08（adapt-messages.ts），与运行时通道 `buildReasoningContentItem` 形状一致。`artifact` 变体（产物文件）本期不加类型不渲染（已知边界），`adaptMessages` 对未知块天然跳过。
