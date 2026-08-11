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

/** 消息内容块（判别联合，type 为判别字段） */
type ContentBlock = TextBlock | ToolUseBlock | ToolResultBlock;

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
// 会话（对应 openapi Conversation schema，字段 snake_case）
// ════════════════════════════════════════════

/** 会话实体（后端裸返回，不经 ApiResponse 包装） */
interface Conversation {
  id: string;
  tenant_id: string;
  user_id: string;
  title: string;
  model: string;
  status: string;
  max_turns: number;
  max_cost_usd: number;
  total_turns: number;
  total_cost_usd: number;
  created_at: number;
  updated_at: number;
  system_prompt?: string | null;
}

/** 创建会话请求（对应 openapi CreateConversationRequest） */
interface CreateConversationRequest {
  title: string;
  model: string;
  system_prompt?: string | null;
}

export type {
  ChatRole,
  ChatStatus,
  ChatMessage,
  TextBlock,
  ToolUseBlock,
  ToolResultBlock,
  ContentBlock,
  MessageRecord,
  Conversation,
  CreateConversationRequest,
};
