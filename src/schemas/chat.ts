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
 * chat 领域消息（运行中的流式消息，由 FAiChat 组件维护）。
 * 后端历史消息加载不在本批接口范围（/conversation/{id} 不含 messages 字段）。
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
  Conversation,
  CreateConversationRequest,
};
