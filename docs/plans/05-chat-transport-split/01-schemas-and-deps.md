# 步骤 01：schemas 类型扩展 + 依赖声明

> 文件：`src/schemas/agent.ts`（新增）、`src/schemas/chat.ts`（改造）、`package.json`、`.agents/pipeline.config.yaml`
> 依赖：无（叶子模块，一切的基础）

---

## 目标

建立两段式传输的类型基础：agent 表面 + subscriber 事件 payload（`schemas/agent.ts`）、POST /chat 受理与停止 DTO（`schemas/chat.ts`）；移除 `@ag-ui/client` 与 `@ag-ui/core`，类型全部自建；补齐 spec_mapping。

---

## 模块结构

```
src/schemas/agent.ts   [新增] agent 表面 / subscriber / 事件 payload（纯类型，零依赖）
src/schemas/chat.ts    [改造] 追加 ChatAcceptResponse / ChatStopInput / ChatStopResponse
package.json           [改造] dependencies 删 @ag-ui/client、删 @ag-ui/core（不存在直接依赖则忽略）
.agents/pipeline.config.yaml  [改造] spec_mapping 补 agent.ts / chat-agent.ts
```

---

## 核心定义

### 1. `src/schemas/agent.ts`（新增）

组件与 services 共享的「chat 传输表面」类型。**纯结构类型，不 import ag-ui / @ag-ui/core / Semi / 任何上层**，是 subscriber 与 agent 表面的唯一事实源（ADR-006 §2 修订：不使用 ag-ui 类型包，`AgentMessage` / `RunAgentParameters` / `AgentInterrupt` 结构对齐后端 `RunAgentInput` / ag-ui 事件契约 / ADR-005 interrupt，向上结构对齐保持契约一致）。

```typescript
// agent 传输表面（两段式通道，ADR-006）
// 纯类型文件：只放 interface / type，不放函数与副作用（对齐 schemas 约定）
// 结构对齐 ag-ui / 后端契约（ADR-006 §2 修订：类型自建，不依赖 @ag-ui/core）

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

/** 中断结构（对齐 ADR-005 interrupt；metadata 为后端透传的 tool_use 参数） */
interface AgentInterrupt {
  id: string;
  reason?: string;
  message?: string;
  metadata?: Record<string, unknown>;
}

/** run 终态 */
type RunOutcome = { type: 'success' } | { type: 'interrupt'; interrupts?: AgentInterrupt[] };

// ── 事件 payload（ChatAgent 从 raw AG-UI 事件归一化后按此分发）──
interface RunStartedPayload { runId: string; }
interface RunFinishedPayload { runId: string; outcome: RunOutcome; }
interface RunErrorPayload { runId: string; message?: string; }
interface TextMessageStartedPayload { messageId: string; }
interface TextMessageContentPayload { messageId: string; delta: string; }
interface TextMessageEndPayload { messageId: string; textMessageBuffer?: string; } // 后端若携带则兜底
interface ReasoningMessageStartedPayload { messageId: string; }
interface ReasoningMessageContentPayload { messageId: string; delta: string; }
interface ReasoningMessageEndPayload { messageId: string; reasoningMessageBuffer?: string; }
interface ToolCallStartedPayload { toolCallId: string; toolCallName?: string; }
interface ToolCallEndPayload { toolCallId: string; toolCallName: string; toolCallArgs: Record<string, unknown>; }
interface ToolCallResultPayload { toolCallId: string; content: string; isError?: boolean; }
interface StepStartedPayload { stepId: string; stepName?: string; }
interface StepFinishedPayload { stepId: string; stepName?: string; }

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
  abortRun(): void | Promise<void>;   // POST /chat/stop（协作式停止，ADR-025）+ 停止事件分发
  connect(): void;                    // 打开 GET 通道（挂载时 attach 该会话事件流）
  dispose(): void;                    // 关闭通道 + 清 subscriber（卸载清理，不 POST stop）
  addMessage(message: AgentMessage): void;
  setMessages(messages: AgentMessage[]): void;
}

export type { /* 上述全部类型 */ };
```

### 2. `src/schemas/chat.ts`（改造）

文件末尾导出区前追加三个 DTO（对齐 openapi `ChatAcceptResponse` / `ChatStopInput` / `ChatStopResponse`）：

```typescript
// ════════════════════════════════════════════
// 两段式传输 DTO（ADR-006 / ADR-026）
// ════════════════════════════════════════════

/** POST /chat 受理响应——job 入队确认（不再 SSE 升级） */
interface ChatAcceptResponse {
  conversationId: string;
  jobId: string;
  /** 恒 'accepted' */
  status: string;
  /** 'run' | 'resume' */
  jobType: string;
}

/** POST /chat/stop 请求体 */
interface ChatStopInput {
  /** 会话线程 ID（= conversation_id 十进制字符串） */
  threadId: string;
}

/** POST /chat/stop 响应（幂等，恒 200） */
interface ChatStopResponse {
  /** 'accepted' | 'waiting_hint' | 'noop' */
  status: string;
  message: string;
}
```

导出区追加 `ChatAcceptResponse` / `ChatStopInput` / `ChatStopResponse`。

### 3. `package.json`

- `dependencies` 移除 `"@ag-ui/client": "^0.0.57"`（ADR-006 决策 3）
- 确认 `@ag-ui/core` **无直接依赖**（ADR-006 §2 修订：彻底移除类型依赖，`schemas/agent.ts` 自建类型结构对齐后端契约；若存在传递/直接声明一并清掉）

> 移除两者后运行 `yarn install` 更新锁文件。`@ag-ui/client` / `@ag-ui/core` 从 `package.json` 与 `src/` 全部 import 中消失（验收时 grep 确认）。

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

1. **事件 payload 独立于 ag-ui 包**：`schemas` 是叶子且 `chat.ts` 明确不 import ag-ui；subscriber 的 delta/messageId 语义由 `schemas/agent.ts` 自描述，raw 事件 → payload 的收窄归一化放在 services 层（ChatAgent）。ADR-006 §2 修订为**类型自建**——`AgentMessage` / `RunAgentParameters` / `AgentInterrupt` 的结构对齐 `@ag-ui/core`（`RunAgentInput` / `Message` / `Interrupt`）与后端契约，彻底移除 ag-ui 类型依赖，不在任何层 import ag-ui 包。
2. **CONTENT 给原始 `delta` 而非滞后 buffer**：这是 ADR-006 负面后果的落地——client apply 层「buffer 滞后一个 delta」的怪癖随 @ag-ui/client 移除而消失，累积职责移交 hook（步骤 06），语义更直。
3. **新增 STARTED 回调**：防御机制需要「start → 建立内容项」事件，subscriber 必须显式订阅 `*_STARTED`（现状 hook 只处理 RUN_STARTED + CONTENT/END）。
4. **`connect/dispose` 补充进表面**：通道生命周期归 agent 层（ADR-006 决策 3），组件挂载 attach、卸载关闭，pages 不直连 SSE。
5. **`runAgent` 解析于 POST 受理**：两段式下 POST 仅「受理/失败」信号（ADR-006 决策 1），promise 语义从「run 结束」变为「发送受理」；run 的终态改由事件驱动。
