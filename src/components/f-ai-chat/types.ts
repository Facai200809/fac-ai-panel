// types.ts
// f-ai-chat 组件的全部对外类型（props、配置、渲染覆盖）与内置常量。
// 作为后续步骤（adapter / hook / renderers / index）的类型契约基础。
import type { AgentMessage, ChatAgentSurface, RunAgentParameters } from '@/schemas/agent';
// Semi 原生组件 props 类型从 lib/es 深路径导入（包 exports 已声明，类型稳定）
import type { AIChatDialogueProps } from '@douyinfe/semi-ui/lib/es/aiChatDialogue/interface';
import type { AIChatInputProps } from '@douyinfe/semi-ui/lib/es/aiChatInput/interface';
import type { Artifact, AskUserArgs, ConversationStatus, ToolCallMessage, UploadFileResponse } from '@/schemas/chat';
import type { ModelSelectOption } from '@/schemas/model';
import type { AgentSelectOption } from '@/schemas/agent-management';
// 本地 svg 资源：Vite 编译为 URL 字符串（avatar 字段接受 url）
import AssistantAvatar from '@/assets/svgs/black-rect-logo.svg';

// ════════════════════════════════════════════
// 运行状态
// ════════════════════════════════════════════

/** 组件运行状态，映射 ag-ui 生命周期（waiting = ask_user 中断待决策） */
type AgUiChatRunState = 'idle' | 'running' | 'waiting' | 'error' | 'cancelled';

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

/** 思考块渲染 props——每轮 reasoning 独立成项，这里只承载单轮文本 */
interface ReasoningRenderProps {
  /** 本轮思考文本（不聚合多轮，标题无需轮数标注） */
  content: string;
  /** 所在助手消息是否流式中（true 时默认展开折叠面板） */
  isStreaming?: boolean;
}

/** 产物渲染 props */
interface ArtifactRenderProps {
  /** 产物条目列表（同 batch 聚合；元素 {path,suffix,size}） */
  artifacts: Artifact[];
  /** 点击产物卡片回调（pages 注入，打开全局预览；可选） */
  onArtifactClick?: (artifact: Artifact) => void;
}

/** 步骤渲染 props */
interface StepRenderProps {
  stepName: string;
  isActive?: boolean;
}

/** 自定义渲染覆盖项——pages 可注入精装版替换简陋默认 */
interface AgUiRendererOverrides {
  /** 工具调用渲染（默认用 ToolCallRenderer；接收单条合并后的 toolCall） */
  toolCall?: (props: { toolCall: ToolCallMessage }) => React.ReactNode;
  /** 思考块渲染（默认用 ReasoningRenderer） */
  reasoning?: (props: ReasoningRenderProps) => React.ReactNode;
  /** 产物渲染（默认用 ArtifactRenderer） */
  artifact?: (props: ArtifactRenderProps) => React.ReactNode;
  /** 用户上传文件块渲染（默认 FileRenderer：单文件卡片，复用 ArtifactCardItem 视觉） */
  file?: (props: { path: string }) => React.ReactNode;
  /** 步骤渲染（默认用 StepRenderer） */
  step?: (props: StepRenderProps) => React.ReactNode;
}

// ════════════════════════════════════════════
// AskUserCard props（ADR-005 §5）
// ════════════════════════════════════════════

/**
 * AskUserCard 问答卡片 props。
 * 由 FAiChat 经 buildContentItemRenderer 注入 AskUserCard 时传入。
 */
interface AskUserCardProps {
  /** 工具调用 ID（resume 时回填到 interruptId） */
  id: string;
  /** 问题参数 */
  args: AskUserArgs;
  /** 用户答案（有 = disabled，无 = 可交互） */
  result?: string;
  /** 当前会话状态（后端原始 status，卡片表单与提交锁的权威来源；仅 running 锁定，waiting 解锁） */
  conversationStatus: ConversationStatus;
  /** 提交回调（由 FAiChat 注入，内部走 resume） */
  onSubmit: (payload: string | string[]) => void;
  /** 取消回调（可选） */
  onCancel?: () => void;
}

// ════════════════════════════════════════════
// FAiChatProps — 主组件 props
// ════════════════════════════════════════════

/**
 * 待发送的用户附件（输入区 attachments → sendMessage）。
 * 已上传的携带 `path`（续聊 attach 即上传，存 attachment.response.path）；
 * 挂起的只有 `file`（首聊草稿无 conversation_id，发送时才上传拿 path）。
 */
interface ChatAttachmentInput {
  /** 本地文件实例 */
  file: File;
  /** 原始文件名 */
  name: string;
  /** workspace 相对路径（已上传才有） */
  path?: string;
}

/**
 * FAiChat 组件 props。
 * 最小必填仅 `agent`；其余内置默认或选填。
 */
interface FAiChatProps {
  // ── 最小必填 ──
  /** agent 实例（两段式传输表面，见 schemas/agent），由 pages 构造注入 */
  agent: ChatAgentSurface;

  // ── 受控会话身份（ADR-014 三态合一）──
  /**
   * 受控会话 id：组件不再经 React key 重挂载，改由本字段驱动内部 agent.attach 与画布重置。
   * null = 草稿；「草稿确认」（null→id，惰性建会话）不重置流式内容，「真实切换」（id↔id′/id→null）才重置。
   */
  conversationId?: string | null;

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
  /** 发送前改写 agent.messages 数组（可加 system prompt / 附加上下文 / 改写文本），默认 identity */
  transformInput?: (messages: AgentMessage[]) => AgentMessage[];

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

  // ── 终态历史刷新（补充决策 4）──
  /** run 终态（success / error / cancelled）回调：pages 据此拉取该会话历史做权威刷新；waiting 不触发 */
  onRunFinished?: () => void;
  /** run 开始（RUN_STARTED）回调：pages 据此同步会话列表 status（发起 / resume 后置 running） */
  onRunStarted?: () => void;
  /** 外部历史同步：run 终态后 pages 适配的后端消息；引用变化时非受控模式整体替换内部 chats */
  syncedMessages?: AIChatDialogueProps['chats'];

  // ── 渲染覆盖 ──
  /** 自定义渲染覆盖 */
  renderers?: AgUiRendererOverrides;
  /** 空态节点，默认 Semi Empty */
  emptyState?: React.ReactNode;
  /** 产物卡片点击回调（pages 注入，打开全局 SideSheet 预览；默认无） */
  onArtifactClick?: (artifact: Artifact) => void;
  /** 用户文件上传回调（pages 注入，内部经 services/uploadConversationFile）：返回 workspace 相对路径（file 块 path 用） */
  uploadFile?: (conversationId: string, file: File) => Promise<UploadFileResponse>;

  // ── 杂项 ──
  /** 输入框占位符 */
  placeholder?: string;
  /** 自定义类名 */
  className?: string;
  /** 自定义样式 */
  style?: React.CSSProperties;

  // ── 中断交互（ADR-005）──
  /** 当前会话状态，用于驱动 AskUserCard disable 逻辑 + 输入框锁定 */
  conversationStatus?: ConversationStatus;

  // ── 模型选择（ADR-011 §5，接真实 /models 列表）──
  /** 模型选择选项（登录用户可见精简列表；由 pages 从 services/model.listOptions() 拉取注入）。空/缺省时不渲染模型控件 */
  modelOptions?: ModelSelectOption[];
  /** 当前选中模型（受控：pages 把 value/model_id 回读，作为会话创建的 model 参数覆盖 DEFAULT_MODEL） */
  selectedModelId?: string;
  /** 模型选中值变更回调（pages 据此刻录选中 model_id） */
  onModelSelect?: (modelId: string) => void;

  // ── agent 选择（ADR-032，接 /agent/list 已启用列表）──
  /** agent 选择选项（登录用户可见已启用列表；由 pages 从 services/agent.listOptions() 拉取注入）。空/缺省时不渲染 agent 控件 */
  agentOptions?: AgentSelectOption[];
  /** 当前选中 agent（受控：pages 把 value/agent_id 回读，作为会话创建绑定的 agent_id） */
  selectedAgentId?: string;
  /** agent 选中值变更回调（pages 据此刻录选中 agent_id） */
  onAgentSelect?: (agentId: string) => void;
}

// ════════════════════════════════════════════
// 内置默认常量
// ════════════════════════════════════════════

/** 内置默认角色配置（未登录回退值），允许 pages 引用或扩展后覆盖；
 *  user 角色名由 FAiChat 在组件内从 auth store 取登录名注入覆盖（见 index.tsx） */
const DEFAULT_ROLE_CONFIG = {
  user: { name: '我' },
  assistant: { name: 'Facai', avatar: AssistantAvatar },
  system: { name: '系统' },
} as const;

// ════════════════════════════════════════════
// 导出
// ════════════════════════════════════════════

export type {
  AgUiChatRunState,
  DialoguePassthroughProps,
  InputPassthroughProps,
  ReasoningRenderProps,
  ArtifactRenderProps,
  StepRenderProps,
  AgUiRendererOverrides,
  AskUserCardProps,
  ChatAttachmentInput,
  FAiChatProps,
};

export { DEFAULT_ROLE_CONFIG };
