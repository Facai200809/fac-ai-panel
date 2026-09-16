// chat 领域纯类型 / DTO。叶子模块，无逻辑无副作用，禁止 import 任何上层（含 Semi-UI / ag-ui）。
// 字段命名遵循后端 openapi 约定（snake_case），避免逐字段映射。
// 决策依据：docs/external/openapi.yaml

// ════════════════════════════════════════════
// 角色与状态（OpenAI Response 约定）
// ════════════════════════════════════════════

/** 消息角色 */
type ChatRole = 'user' | 'assistant' | 'system';

/** 消息生命周期状态 */
type ChatStatus =
  | 'queued'
  | 'in_progress'
  | 'incomplete'
  | 'completed'
  | 'failed'
  | 'cancelled';

/**
 * chat 领域消息（运行中的流式消息，由 FAiChat 组件维护，content 为纯文本）。
 * 与后端 MessageRecord 不同：MessageRecord.content 是 ContentBlock[]，需经适配后用于 initialMessages。
 */
interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  status: ChatStatus;
  /** ISO 时间字符串 */
  created_at: string;
  /** 助手消息可选的模型标识 */
  model?: string;
}

// ════════════════════════════════════════════
// 消息内容块（对应 openapi ContentBlock oneOf，ag-ui / Claude content block 结构）
// ════════════════════════════════════════════

/** 纯文本块 */
interface TextBlock {
  type: 'text';
  text: string;
}

/** 工具调用请求（LLM 发起） */
interface ToolUseBlock {
  type: 'tool_use';
  id: string;
  name: string;
  /** 工具入参（结构因工具而异） */
  input: unknown;
}

/** 工具执行结果（回传给 LLM） */
interface ToolResultBlock {
  type: 'tool_result';
  tool_use_id: string;
  content: string;
  is_error: boolean;
}

/** 推理内容块（如 DeepSeek thinking mode 的 reasoning_content） */
interface ReasoningBlock {
  type: 'reasoning';
  /** 推理/思考过程文本 */
  reasoning: string;
}

/** 产物内容块（后端落库的记录载体，如生成的教程/文件） */
interface ArtifactBlock {
  type: 'artifact';
  /** 产物路径（workspace 相对路径，如 "bubble-sort-tutorial.html"） */
  path: string;
  /** 文件大小智能单位字符串（如 "50B" / "32K" / "64M"；可选，旧数据缺省） */
  size?: string;
  /** 文件扩展名（去点小写，如 "json"；无扩展名为空串；可选，旧数据缺省） */
  suffix?: string;
}

/**
 * 用户上传文件引用块（对齐 openapi file 块，ADR-053）。
 * 仅存 workspace 相对路径（如 "uploads/report.md"），**不嵌入文件内容**。
 * 用户先经 POST /upload 上传文件落盘到会话工作空间 uploads/ 目录，再把相对路径
 * 放进消息的 file 块；后端构建 LLM 上下文时转成提示文本引导模型调 read_file 读取。
 */
interface FileBlock {
  type: 'file';
  /** workspace 相对路径（如 "uploads/report.md"） */
  path: string;
}

/** 消息内容块（判别联合，type 为判别字段） */
type ContentBlock = TextBlock | ToolUseBlock | ToolResultBlock | ReasoningBlock | ArtifactBlock | FileBlock;

// ════════════════════════════════════════════
// 历史消息记录（对应 openapi MessageRecord，后端 /message/list 返回）
// ════════════════════════════════════════════

/** 后端历史消息记录（content 为 ContentBlock[]，区别于流式 ChatMessage） */
interface MessageRecord {
  id: string;
  tenant_id: string;
  conversation_id: string;
  role: string;
  /** 内容块数组（ag-ui content block 结构） */
  content: ContentBlock[];
  created_at: number;
  updated_at: number;
  /** 所属批次（从 1 起；null = 未关联批次，如 system 消息） */
  batch?: number | null;
  /** token 计数 */
  token_count?: number | null;
  /** 所属轮次（batch 内相对轮次） */
  turn?: number | null;
}

// ════════════════════════════════════════════
// 会话状态枚举（ADR-005，对齐后端 Conversation.status）
// ════════════════════════════════════════════

/**
 * 会话生命周期状态（后端 source of truth，对齐后端 Conversation.status）。
 * - active：初始状态（会话创建时默认）
 * - running：agent 正在执行（禁止发起新请求，后端 422）
 * - waiting：挂起等待外部决策（ask_user / Hook Suspend，必须 resume 才能继续）
 * - completed：正常完成（EndTurn / 终止工具 / MaxTokens）
 * - budget_exhausted：预算耗尽（轮次或成本超限，终态）
 * - stopped：协作式停止（ADR-025，run 在安全点收口，终态）
 */
type ConversationStatus =
  | 'active'
  | 'running'
  | 'completed'
  | 'budget_exhausted'
  | 'waiting'
  | 'stopped';

// ════════════════════════════════════════════
// 工具调用消息类型
// ════════════════════════════════════════════

/**
 * 工具调用消息的数据载体（chats 中的一种 ContentItem）。
 * 不再有 group 语义：tool_use 与同 id 的 tool_result 合并为单条，由 renderer 直接渲染。
 * 两通道（历史 adaptMessages / 运行时 TOOL_CALL 事件）均映射为此类型。
 */
interface ToolCallMessage {
  /** 工具调用 ID（= tool_use_id = call_id） */
  id: string;
  /** 固定标识，用于 Semi ContentItem renderer 分流 */
  type: 'tool_call';
  /** 工具名称 */
  name: string;
  /** 工具入参（结构因工具而异） */
  args?: Record<string, unknown>;
  /** 工具执行结果（由 tool_result / TOOL_CALL_RESULT 事件回填） */
  result?: string;
  /** 结果是否为错误（由 tool_result.is_error / TOOL_CALL_RESULT 回填） */
  is_error?: boolean;
}

// ════════════════════════════════════════════
// ask_user 中断交互类型（ADR-005）
// ════════════════════════════════════════════

/** ask_user 提问类型 */
type AskUserType = 'text' | 'single_select' | 'multi_select';

/**
 * ask_user 工具入参 / interrupt.metadata 结构。
 * 来源：TOOL_CALL_ARGS 拼接的完整 JSON（运行时）或 tool_use.input（历史消息）。
 */
interface AskUserArgs {
  /** 问题文本 */
  question: string;
  /** 提问类型，缺省按 text 处理 */
  type?: AskUserType;
  /** 选项列表（single_select / multi_select 才有） */
  options?: string[];
}

/**
 * ask_user 问答卡片的数据载体（chats 中的一种特殊 ContentItem / Message）。
 * 两通道（历史 adaptMessages / 运行时 RUN_FINISHED）均映射为此类型。
 * 卡片 UI 只看 result 有无决定可交互性（见 ADR-005 §5）。
 */
interface AskUserMessage {
  /** 工具调用 ID（= interrupt.id = tool_use_id = call_id，resume 时回填） */
  id: string;
  /** 固定标识，用于 Semi ContentItem renderer 分流 */
  type: 'ask_user';
  /** 问题参数 */
  args: AskUserArgs;
  /** 用户答案（有 = 已回答 disabled，无 = 可交互）；由 tool_result 或 TOOL_CALL_RESULT 事件回填 */
  result?: string;
}

/**
 * resume 恢复条目（对应 ag-ui ResumeEntry，payload 格式按 AskUserType）。
 * - text / single_select：payload 为 string
 * - multi_select：payload 为 string[]
 */
interface ResumeEntry {
  /** 关联的中断 ID（= AskUserMessage.id） */
  interruptId: string;
  /** 恢复状态 */
  status: 'resolved' | 'cancelled';
  /** 用户决策内容（cancelled 时省略） */
  payload?: string | string[];
}

// ════════════════════════════════════════════
// 会话（对应 openapi Conversation schema，字段 snake_case）
// ════════════════════════════════════════════


/** 会话产物条目（对应 openapi ConversationArtifact；suffix/size 可选，旧数据缺省） */
interface Artifact {
  /** workspace 相对路径（下载/展示用，如 "data.json"） */
  path: string;
  /** 文件扩展名（去点小写，如 "json"；无扩展名为空串） */
  suffix?: string;
  /** 文件大小智能单位字符串（如 "50B" / "32K" / "64M"） */
  size?: string;
}



/** 会话实体（后端裸返回，不经 ApiResponse 包装） */
interface Conversation {
  id: string;
  tenant_id: string;
  user_id: string;
  title: string;
  model_id: string;
  /** 绑定 agent 定义 ID（ADR-032 决策 1：每个对话绑定一次；None = 未绑定，走现状装配） */
  agent_id?: string | null;
  status: ConversationStatus;
  max_turns: number;
  max_cost_usd: number;
  total_turns: number;
  total_cost_usd: number;
  created_at: number;
  updated_at: number;
  system_prompt?: string | null;
  artifacts?: Artifact[];
}



/** 创建会话请求（对应 openapi CreateConversationRequest；model_id 可空，None = 后端 is_default 兜底） */
interface CreateConversationRequest {
  title: string;
  /** 绑定的 model_id（openapi CreateConversationRequest.model_id 可空；未选不传，后端 is_default 兜底）——雪花 ID 字符串 */
  model_id?: string | null;
  /** 绑定 agent 定义 ID（ADR-032 决策 1：每个对话绑定一次；None = 未绑定，走现状装配） */
  agent_id?: string | null;
  system_prompt?: string | null;
}

/** 更新会话请求（对应 openapi UpdateConversationRequest，所有字段可选，未提供的不更新） */
interface UpdateConversationRequest {
  title?: string;
  model_id?: string;
  system_prompt?: string | null;
}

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

/**
 * 用户文件上传响应（对应 openapi UploadFileResponse，POST /upload/{conversation_id}）。
 * 前端得到 `path`（workspace 相对路径，如 `uploads/report.md`）后，
 * 在 POST /chat 消息的 file 块中引用该路径，AI 据此调 read_file 读取分析。
 */
interface UploadFileResponse {
  /** 原始文件名（后端清洗后 basename） */
  filename: string;
  /** workspace 相对路径（前端放入消息 file 块的 path 字段） */
  path: string;
  /** 文件大小智能单位字符串（如 "50B" / "32K" / "64M"） */
  size: string;
}

export type {
  ChatRole,
  ChatStatus,
  ChatMessage,
  TextBlock,
  ToolUseBlock,
  ToolResultBlock,
  ReasoningBlock,
  ArtifactBlock,
  FileBlock,
  ContentBlock,
  MessageRecord,
  Conversation,
  CreateConversationRequest,
  UpdateConversationRequest,
  ConversationStatus,
  ToolCallMessage,
  AskUserType,
  AskUserArgs,
  AskUserMessage,
  ResumeEntry,
  ChatAcceptResponse,
  ChatStopInput,
  ChatStopResponse,
  UploadFileResponse,
  Artifact,
};
