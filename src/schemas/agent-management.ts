// Agent 管理的纯类型契约：AgentApiDTO / CreateAgentRequest / UpdateAgentRequest。
// 叶子模块：只放类型，不 import 任何业务上层，无逻辑无副作用。
// 决策依据：ADR-009 §2、docs/external/openapi.yaml（components.schemas）。
//
// 命名说明：文件名为 agent-management.ts 而非 agent.ts——后者已被 AG-UI 传输表面契约
// （两段式通道，映射到 spec/f-ai-chat.md）占用，管理层类型独立成叶子文件避免命名/契约冲突。

/** agent 定义元数据（对齐 openapi AgentMeta） */
export interface AgentApiDTO {
  /** agent ID（openapi int64 序列化为 string，对齐项目既有雪花 ID 约定） */
  id: string;
  /** 租户 ID（number，openapi int64，仅展示） */
  tenant_id: number;
  /** 个人 owner（number，openapi int64；0 = 平台虚拟用户 0） */
  owner_user_id: number;
  /** agent 名（同租户 + 同 owner 下唯一） */
  name: string;
  /** 描述 */
  description: string;
  /** custom_system_prompt（指导主体段，注入完整 system_prompt 最末段） */
  system_prompt: string;
  /** provider/model */
  model: string;
  /** 预算：轮次上限（0 = 无限制） */
  max_turns: number;
  /** 预算：成本上限美元（0 = 无限制） */
  max_cost_usd: number;
  /** 是否启用（启停经 update.enabled 提交，无独立 enable/disable 端点） */
  enabled: boolean;
}

/** 创建 agent 定义请求体（对齐 openapi CreateAgentRequest：name/description/system_prompt/model 必填） */
export interface CreateAgentRequest {
  /** agent 名（同租户 + 同 owner 下唯一） */
  name: string;
  /** 描述 */
  description: string;
  /** custom_system_prompt（指导主体段） */
  system_prompt: string;
  /** provider/model */
  model: string;
  /** 可选：预算轮次上限默认 0 = 无限制 */
  max_turns?: number;
  /** 可选：预算成本上限美元默认 0 = 无限制 */
  max_cost_usd?: number;
}

/** 更新 agent 定义请求体（对齐 openapi UpdateAgentRequest：全字段可选，更新传入的非空字段） */
export interface UpdateAgentRequest {
  description?: string | null;
  /** 启停唯一入口（无独立 enable/disable 端点） */
  enabled?: boolean | null;
  max_cost_usd?: number | null;
  max_turns?: number | null;
  model?: string | null;
  name?: string | null;
  system_prompt?: string | null;
}