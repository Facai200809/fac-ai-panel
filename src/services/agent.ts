// Agent 业务编排：透传 apis/agent。service 不持有状态、不读写 localStorage（持久化归 store），
// 保持无状态 / 可单测（对齐 services/mcp.ts / services/skill.ts）。决策依据：ADR-009 §2。
import type {
  AgentApiDTO,
  AgentDetail,
  AgentListDTO,
  CreateAgentRequest,
  UpdateAgentRequest,
} from '@/schemas/agent-management';
import type { PaginatedResult } from '@/schemas/common';
import { agentApi } from '@/apis/agent';
import type { AgentListParams } from '@/apis/agent';

const agentService = {
  /** 分页查询列表（items 带绑定 brief 集） */
  list(params?: AgentListParams): Promise<PaginatedResult<AgentListDTO>> {
    return agentApi.list(params);
  },

  /** 查询单个详情（含完整绑定集 mcps/skills） */
  getById(id: string): Promise<AgentDetail> {
    return agentApi.getById(id);
  },

  /** 创建 agent 定义 */
  create(payload: CreateAgentRequest): Promise<AgentApiDTO> {
    return agentApi.create(payload);
  },

  /** 编辑（全字段可选；enabled 为唯一启停入口） */
  update(id: string, payload: UpdateAgentRequest): Promise<AgentApiDTO> {
    return agentApi.update(id, payload);
  },

  /** 删除 agent 定义（软删） */
  remove(id: string): Promise<AgentApiDTO> {
    return agentApi.remove(id);
  },

  /** 绑定 mcp server 到 agent */
  bindMcp(id: string, serverId: string): Promise<AgentApiDTO> {
    return agentApi.bindMcp(id, serverId);
  },

  /** 从 agent 解绑 mcp server */
  unbindMcp(id: string, serverId: string): Promise<AgentApiDTO> {
    return agentApi.unbindMcp(id, serverId);
  },

  /** 绑定 skill 到 agent */
  bindSkill(id: string, skillId: string): Promise<AgentApiDTO> {
    return agentApi.bindSkill(id, skillId);
  },

  /** 从 agent 解绑 skill */
  unbindSkill(id: string, skillId: string): Promise<AgentApiDTO> {
    return agentApi.unbindSkill(id, skillId);
  },
};

export { agentService };