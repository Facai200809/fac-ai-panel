// types.ts
// f-ai-chat 组件的全部对外类型（props、配置、渲染覆盖）与内置常量。
// 作为后续步骤（adapter / hook / renderers / index）的类型契约基础。
import type { AbstractAgent, Message, RunAgentParameters } from '@ag-ui/client';
// Semi 原生组件 props 类型从 lib/es 深路径导入（包 exports 已声明，类型稳定）
import type { AIChatDialogueProps } from '@douyinfe/semi-ui/lib/es/aiChatDialogue/interface';
import type { AIChatInputProps } from '@douyinfe/semi-ui/lib/es/aiChatInput/interface';

// ════════════════════════════════════════════
// 运行状态
// ════════════════════════════════════════════

/** 组件运行状态，映射 ag-ui 生命周期 */
type AgUiChatRunState = 'idle' | 'running' | 'error' | 'cancelled';

// ════════════════════════════════════════════
// Semi 原生 props 透传类型（从组件 props 派生，排除组件自管字段）
// ════════════════════════════════════════════

/** AIChatDialogue 原生 props，排除组件自管字段（chats/roleConfig/onChatsChange/renderDialogueContentItem 由组件内部驱动） */
type DialoguePassthroughProps = Omit<
  AIChatDialogueProps,
  'chats' | 'roleConfig' | 'onChatsChange' | 'renderDialogueContentItem'
>;

/** AIChatInput 原生 props，排除组件自管字段（generating/onMessageSend/onStopGenerate/placeholder 由组件内部驱动） */
type InputPassthroughProps = Omit<
  AIChatInputProps,
  'generating' | 'onMessageSend' | 'onStopGenerate' | 'placeholder'
>;

// ════════════════════════════════════════════
// 渲染覆盖类型
// ════════════════════════════════════════════

/** 工具调用渲染 props */
interface ToolCallRenderProps {
  toolCallId: string;
  toolCallName: string;
  args?: Record<string, unknown>;
  result?: string;
}

/** 思考块渲染 props */
interface ReasoningRenderProps {
  content: string;
  isStreaming?: boolean;
}

/** 步骤渲染 props */
interface StepRenderProps {
  stepName: string;
  isActive?: boolean;
}

/** 自定义渲染覆盖项——pages 可注入精装版替换简陋默认 */
interface AgUiRendererOverrides {
  /** 工具调用渲染（默认用 ToolCallRenderer） */
  toolCall?: (props: ToolCallRenderProps) => React.ReactNode;
  /** 思考块渲染（默认用 ReasoningRenderer） */
  reasoning?: (props: ReasoningRenderProps) => React.ReactNode;
  /** 步骤渲染（默认用 StepRenderer） */
  step?: (props: StepRenderProps) => React.ReactNode;
}

// ════════════════════════════════════════════
// FAiChatProps — 主组件 props
// ════════════════════════════════════════════

/**
 * FAiChat 组件 props。
 * 最小必填仅 `agent`；其余内置默认或选填。
 */
interface FAiChatProps {
  // ── 最小必填 ──
  /** ag-ui agent 实例，由 pages 构造注入 */
  agent: AbstractAgent;

  // ── 身份（内置默认）──
  /** 角色配置，内置 DEFAULT_ROLE_CONFIG */
  roleConfig?: AIChatDialogueProps['roleConfig'];

  // ── Semi 原生透传 ──
  /** 透传 AIChatDialogue 原生 props */
  dialogueProps?: DialoguePassthroughProps;
  /** 透传 AIChatInput 原生 props */
  inputProps?: InputPassthroughProps;

  // ── 受控模式 ──
  /** 传入则切换完全受控模式 */
  chats?: AIChatDialogueProps['chats'];
  /** 受控模式消息变更回调（含 ag-ui 增量） */
  onChatsChange?: AIChatDialogueProps['onChatsChange'];

  // ── 半受控 ──
  /** 非受控模式初始消息，默认 [] */
  initialMessages?: AIChatDialogueProps['chats'];

  // ── 发送前转换 ──
  /** 发送前改写 ag-ui messages 数组（可加 system prompt / 附加上下文 / 改写文本），默认 identity */
  transformInput?: (messages: Message[]) => Message[];

  // ── 运行参数 ──
  /** 透传 agent.runAgent(parameters) 的 tools/context/forwardedProps/resume */
  runParameters?: RunAgentParameters;

  // ── 钩子 ──
  /** 消息列表变更观测回调（受控/半受控均触发） */
  onMessagesChange?: (messages: AIChatDialogueProps['chats']) => void;
  /** 运行状态变更回调 */
  onRunStateChange?: (state: AgUiChatRunState) => void;
  /** 错误回调 */
  onError?: (error: Error) => void;

  // ── 渲染覆盖 ──
  /** 自定义渲染覆盖 */
  renderers?: AgUiRendererOverrides;
  /** 空态节点，默认 Semi Empty */
  emptyState?: React.ReactNode;

  // ── 杂项 ──
  /** 输入框占位符 */
  placeholder?: string;
  /** 自定义类名 */
  className?: string;
  /** 自定义样式 */
  style?: React.CSSProperties;
}

// ════════════════════════════════════════════
// 内置默认常量
// ════════════════════════════════════════════

/** 内置默认角色配置，允许 pages 引用或扩展后覆盖 */
const DEFAULT_ROLE_CONFIG = {
  user: { name: '我' },
  assistant: { name: 'AI 助手' },
  system: { name: '系统' },
} as const;

// ════════════════════════════════════════════
// 导出
// ════════════════════════════════════════════

export type {
  AgUiChatRunState,
  DialoguePassthroughProps,
  InputPassthroughProps,
  ToolCallRenderProps,
  ReasoningRenderProps,
  StepRenderProps,
  AgUiRendererOverrides,
  FAiChatProps,
};

export { DEFAULT_ROLE_CONFIG };
