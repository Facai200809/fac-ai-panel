// Agent 业务编排：透传 apis/agent。service 不持有状态、不读写 localStorage（持久化归 store），
// 保持无状态 / 可单测（对齐 services/mcp.ts / services/skill.ts）。决策依据：ADR-009 §2。
import type {
  AgentApiDTO,
  CreateAgentRequest,
  UpdateAgentRequest,
} from '@/schemas/agent-management';
import type { PaginatedResult } from '@/schemas/common';
import { agentApi } from '@/apis/agent';
import type { AgentListParams } from '@/apis/agent';

const agentService = {
  /** 分页查询列表 */
  list(params?: AgentListParams): Promise<PaginatedResult<AgentApiDTO>> {
    return agentApi.list(params);
  },

  /** 查询单个详情 */
  getById(id: string): Promise<AgentApiDTO> {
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
};

export { agentService };