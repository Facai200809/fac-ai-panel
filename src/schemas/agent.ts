// agent 传输表面（两段式通道，ADR-006）
// 组件与 services 共享的「chat 传输表面」类型。纯结构类型，不 import ag-ui / Semi / 任何上层，
// 是 subscriber 与 agent 表面的唯一事实源（ADR-006 决策 2：类型与运行时分离，ag-ui 类型仅留在
// services 解析层对齐）。纯类型文件：只放 interface / type，不放函数与副作用（对齐 schemas 约定）。
import type { ResumeEntry, ChatAcceptResponse, ChatStopResponse } from './chat';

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
interface RunStartedPayload {
  runId: string;
}
interface RunFinishedPayload {
  runId: string;
  outcome: RunOutcome;
}
interface RunErrorPayload {
  runId?: string;
  message?: string;
}
interface TextMessageStartedPayload {
  messageId: string;
}
interface TextMessageContentPayload {
  messageId: string;
  delta: string;
}
interface TextMessageEndPayload {
  messageId: string;
  textMessageBuffer?: string; // passthrough，若后端携带则兜底
}
interface ReasoningMessageStartedPayload {
  messageId: string;
}
interface ReasoningMessageContentPayload {
  messageId: string;
  delta: string;
}
interface ReasoningMessageEndPayload {
  messageId: string;
  reasoningMessageBuffer?: string; // passthrough，同上
}
interface ToolCallStartedPayload {
  toolCallId: string;
  toolCallName?: string;
}
/** toolCallName/toolCallArgs 由 ChatAgent 累积 TOOL_CALL_ARGS delta 后补全（raw TOOL_CALL_END 仅带 toolCallId，见步骤 03） */
interface ToolCallEndPayload {
  toolCallId: string;
  toolCallName: string;
  toolCallArgs: Record<string, unknown>;
}
interface ToolCallResultPayload {
  toolCallId: string;
  content: string;
  isError?: boolean; // isError 属 passthrough，可选
}
interface StepStartedPayload {
  stepName: string;
}
interface StepFinishedPayload {
  stepName: string;
}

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
  abortRun(): Promise<ChatStopResponse>; // POST /chat/stop（协作式停止，ADR-025）；返回受理语义供 hook 区分 waiting_hint
  connect(): void; // 打开 GET 通道（挂载时 attach 该会话事件流；草稿态 threadId=null 时跳过）
  /** 被动订阅注册（attach 阶段实时回显，用户决策 2026-08-18）：组件挂载时 hook 注册 subscriber，
   *  使 attach 期间到达的进行中 run 事件进入防御式增量模型（START 建项 / 孤儿 delta 丢弃 / 终态拉历史收敛），
   *  不再在 agent 层整体丢弃；runAgent 调用时被该 run 的 subscriber 覆盖；abortRun/dispose 清空 */
  setSubscriber(subscriber: AgentSubscriber | null): void;
  dispose(): void; // 关闭通道 + 清 subscriber（卸载清理，不 POST stop）
  addMessage(message: AgentMessage): void;
  setMessages(messages: AgentMessage[]): void;
}

export type {
  AgentMessage,
  RunAgentParameters,
  AgentInterrupt,
  RunOutcome,
  RunStartedPayload,
  RunFinishedPayload,
  RunErrorPayload,
  TextMessageStartedPayload,
  TextMessageContentPayload,
  TextMessageEndPayload,
  ReasoningMessageStartedPayload,
  ReasoningMessageContentPayload,
  ReasoningMessageEndPayload,
  ToolCallStartedPayload,
  ToolCallEndPayload,
  ToolCallResultPayload,
  StepStartedPayload,
  StepFinishedPayload,
  AgentSubscriber,
  ChatAgentSurface,
};
