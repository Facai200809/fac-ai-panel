// agent 传输表面（两段式通道，ADR-006）
// 纯类型文件：只放 interface / type，不放函数与副作用（对齐 schemas 约定）
// 结构对齐 ag-ui / 后端契约（ADR-006 §2 修订：类型自建，不依赖 @ag-ui/core）
// 依赖方向：叶子模块，仅引用同为叶子的 schemas/chat（取 ResumeEntry），不 import 任何上层。
import type { Artifact, ChatAcceptResponse, ContentBlock, ResumeEntry } from './chat';

/** agent.messages 元素（对齐 ag-ui Message 的最小结构，组件侧不依赖 ag-ui 包） */
interface AgentMessage {
  id: string;
  role: 'user' | 'assistant' | 'system' | 'tool';
  /**
   * 消息内容：纯字符串（无附件场景）或内容块数组（用户消息携带 file 块时）。
   * 对齐后端 AguiMessage.content（serde untagged：旧字符串 / 新版块数组均透传）。
   * 文件引用块 `{ type:'file', path }` 的 path 为 POST /upload 返回的 workspace 相对路径。
   */
  content?: string | ContentBlock[];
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
  /** 来自 schemas/chat（ADR-005）；resume 时回填用户决策 */
  resume?: ResumeEntry[];
}

/** 中断结构（对齐 ADR-005 interrupt；metadata 为后端透传的 tool_use 参数） */
interface AgentInterrupt {
  id: string;
  reason?: string;
  message?: string;
  /** 后端透传的 tool_use 参数（ask_user 场景为 AskUserArgs 结构） */
  metadata?: Record<string, unknown>;
}

/** run 终态 */
type RunOutcome =
  | { type: 'success' }
  | { type: 'interrupt'; interrupts?: AgentInterrupt[] };

// ── 事件 payload（ChatAgent 从 raw AG-UI 事件归一化后按此分发）──
interface RunStartedPayload {
  runId: string;
}
interface RunFinishedPayload {
  runId: string;
  outcome: RunOutcome;
}
interface RunErrorPayload {
  /** run 启动即失败（如模型不合法）时后端可能不携带 runId（run 尚未分配 runId） */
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
  /** 后端若携带则兜底替换 */
  textMessageBuffer?: string;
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
  reasoningMessageBuffer?: string;
}
interface ToolCallStartedPayload {
  toolCallId: string;
  toolCallName?: string;
}
interface ToolCallEndPayload {
  toolCallId: string;
  toolCallName: string;
  /** 工具入参（结构因工具而异）；由传输层归一化保证是对象 */
  toolCallArgs: Record<string, unknown>;
}
/**
 * 工具入参增量（raw `TOOL_CALL_ARGS`）。
 * delta 的分片边界由 LLM 输出流决定，单片不保证是完整 JSON，
 * 消费方必须先累积再解析（见 use-ag-ui-chat 的兜底逻辑）。
 */
interface ToolCallArgsPayload {
  toolCallId: string;
  /** 增量 JSON 片段 */
  delta: string;
}
interface ToolCallResultPayload {
  toolCallId: string;
  content: string;
  isError?: boolean;
}
interface StepStartedPayload {
  stepId: string;
  stepName?: string;
}
interface StepFinishedPayload {
  stepId: string;
  stepName?: string;
}
/** 产物更新事件 payload（raw `artifact-updated`；携带产物条目，path 必填，suffix/size 可选） */
interface ArtifactUpdatedPayload {
  artifact: Artifact;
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
  /**
   * 工具入参增量：仅作 `TOOL_CALL_END` 未携带 args 时的兜底来源，非主路径。
   * 主路径以 `TOOL_CALL_END.toolCallArgs` 为权威（ADR-016 决策 2）。
   */
  onToolCallArgsEvent?(p: ToolCallArgsPayload): void;
  onToolCallEndEvent?(p: ToolCallEndPayload): void;
  onToolCallResultEvent?(p: ToolCallResultPayload): void;
  onStepStartedEvent?(p: StepStartedPayload): void;
  onStepFinishedEvent?(p: StepFinishedPayload): void;
  /** 产物更新（raw `artifact-updated`）：按 path 在当前回合产物项 upsert（命中更新 size，未命中追加） */
  onArtifactUpdatedEvent?(p: ArtifactUpdatedPayload): void;
}

/** agent 表面（对外保持 FAiChat 已消费的形状，ADR-006 决策 3；connect/dispose 为通道生命周期补充） */
interface ChatAgentSurface {
  /** 会话线程 ID（空 = 草稿态，首条消息才建会话并回填） */
  threadId: string | null;
  messages: AgentMessage[];
  isRunning: boolean;
  /** 解析于 POST 受理（job 入队确认），发送失败 reject；终态改由事件驱动 */
  runAgent(parameters: RunAgentParameters, subscriber: AgentSubscriber): Promise<ChatAcceptResponse>;
  /**
   * 幂等保证 threadId 非空：草稿态首调用经注入 createConversation 惰性建会话并回填。
   * 供「文件上传编排」在 runAgent 前显式建立会话（先建会话 → 上传挂起文件 → 再组装含 file 块的消息发送）。
   */
  ensureThreadId(): Promise<void>;
  /** POST /chat/stop（协作式停止）+ 停止事件分发 */
  abortRun(): void | Promise<void>;
  /**
   * 切换 agent 挂接的会话（ADR-014：agent 实例稳定复用，不再随会话经 useMemo 重建）。
   * 会话 id 变化时重开通道；null（草稿）关闭通道。同一构造函数线程内 threadId 由本方法维护。
   */
  attach(conversationId: string | null): void;
  /** 打开 GET 通道（挂载时 attach 该会话事件流；草稿态为 no-op） */
  connect(): void;
  /**
   * 续接**进行中** run（attach 到 running / waiting 会话时由组件调用）：
   * 安装 subscriber 消费该会话后续事件流，**不** POST 新 run（不触发新任务）。
   * 草稿态（无 threadId）为 no-op。通道未打开 / 已断连则打开 / 重连。
   */
  catchUp(subscriber: AgentSubscriber): void;
  /** 关闭通道 + 清 subscriber（卸载清理，不 POST stop） */
  dispose(): void;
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
  ToolCallArgsPayload,
  ToolCallEndPayload,
  ToolCallResultPayload,
  StepStartedPayload,
  StepFinishedPayload,
  ArtifactUpdatedPayload,
  AgentSubscriber,
  ChatAgentSurface,
};