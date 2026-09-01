// Agent 管理的纯类型契约：AgentApiDTO / AgentDetail / 绑定 brief / CreateAgentRequest / UpdateAgentRequest。
// 叶子模块：只放类型，不 import 任何业务上层，无逻辑无副作用。
// 决策依据：ADR-009 §2、docs/external/openapi.yaml（components.schemas）。
//
// 命名说明：文件名为 agent-management.ts 而非 agent.ts——后者已被 AG-UI 传输表面契约
// （两段式通道，映射到 spec/f-ai-chat.md）占用，管理层类型独立成叶子文件避免命名/契约冲突。
import type { McpApiDTO } from './mcp';
import type { SkillApiDTO } from './skill';

/** agent 定义元数据（对齐 openapi AgentMeta） */
export interface AgentApiDTO {
  /** agent ID（openapi int64 序列化为 string，对齐项目既有雪花 ID 约定） */
  id: string;
  /** 租户 ID（openapi string，雪花 ID 十进制字符串） */
  tenant_id: string;
  /** 个人 owner（openapi string；"0" = 平台虚拟用户 0） */
  owner_user_id: string;
  /** agent 名（同租户 + 同 owner 下唯一） */
  name: string;
  /** 描述 */
  description: string;
  /** custom_system_prompt（指导主体段，注入完整 system_prompt 最末段） */
  system_prompt: string;
  /** 绑定的 model_id（openapi AgentMeta.model_id，ADR-033 决策 5）——雪花 ID 十进制字符串 */
  model_id: string;
  /** 预算：轮次上限（0 = 无限制） */
  max_turns: number;
  /** 预算：成本上限美元（0 = 无限制） */
  max_cost_usd: number;
  /** 是否启用（启停经 update.enabled 提交，无独立 enable/disable 端点） */
  enabled: boolean;
}

/** 绑定 MCP server 的轻量展示项（openapi AgentMcpBrief：列表入口用，含雪花 ID 供解绑/详情定位） */
export interface AgentMcpBrief {
  /** MCP server ID（雪花 ID，解绑/详情定位用） */
  id: string;
  /** server 名称 */
  name: string;
  /** 描述（可空） */
  description: string | null;
  /** 连接端点 */
  endpoint: string;
  /** 是否启用 */
  enabled: boolean;
}

/** 绑定 skill 的轻量展示项（openapi AgentSkillBrief：列表入口用，含雪花 ID 供解绑/详情定位） */
export interface AgentSkillBrief {
  /** skill ID（雪花 ID，解绑/详情定位用） */
  id: string;
  /** skill 名称 */
  name: string;
  /** 描述（可空） */
  description: string | null;
  /** 是否启用 */
  enabled: boolean;
}

/** agent 列表项（openapi GET /agent/list：AgentMeta 平铺 + 绑定 brief 集） */
export interface AgentListDTO extends AgentApiDTO {
  /** 已绑定 MCP 轻量展示项（可能为空） */
  mcps?: AgentMcpBrief[];
  /** 已绑定 skill 轻量展示项（可能为空） */
  skills?: AgentSkillBrief[];
}

/** agent 详情响应（openapi AgentDetail：AgentMeta 平铺 + 完整绑定集，含 tools 缓存） */
export interface AgentDetail extends AgentApiDTO {
  /** 已绑定 MCP server 完整集（含 tools 缓存） */
  mcps: McpApiDTO[];
  /** 已绑定 skill 完整集 */
  skills: SkillApiDTO[];
}

/** 创建 agent 定义请求体（对齐 openapi CreateAgentRequest：name/description/system_prompt 必填） */
export interface CreateAgentRequest {
  /** agent 名（同租户 + 同 owner 下唯一） */
  name: string;
  /** 描述 */
  description: string;
  /** custom_system_prompt（指导主体段） */
  system_prompt: string;
  /** 绑定的 model_id（openapi CreateAgentRequest.model_id，ADR-033 决策 5；可选可空，雪花 ID 十进制字符串） */
  model_id?: string | null;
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
  /** 绑定的 model_id（openapi UpdateAgentRequest.model_id，ADR-033 决策 5） */
  model_id?: string | null;
  name?: string | null;
  system_prompt?: string | null;
}

/**
 * chat 输入框配置区 agent 选择控件选项。
 * value 用 agent_id（雪花 ID 十进制字符串，禁止转 Number）；label 为 agent 名。
 * 由 services/agent.listOptions() 将 GET /agent/list 已启用项转换为 {value,label,description} 供 components 消费。
 */
export interface AgentSelectOption {
  /** agent ID（十进制字符串） */
  value: string;
  /** 展示文案（agent 名） */
  label: string;
  /** 描述（可选；Select 选项 title 提示） */
  description?: string;
}