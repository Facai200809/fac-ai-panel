// Agent 接口路径声明：分页列表 / 查单条 / 新增 / 编辑 / 删除。经 axios，后端裸返回。
// 决策依据：ADR-009 §2、docs/external/openapi.yaml。
// 不含 mcp/skill 装配绑定/解绑（openapi 无「已绑定查询」端点，见 ADR-009 范围界定）。
import type {
  AgentApiDTO,
  CreateAgentRequest,
  UpdateAgentRequest,
} from '@/schemas/agent-management';
import type { PaginatedResult } from '@/schemas/common';
import { http } from './base';

const AGENT_PATHS = {
  list: '/agent/list',
  create: '/agent/create',
  one: (id: string) => `/agent/${id}`,
} as const;

/** 列表查询参数（openapi GET /agent/list） */
interface AgentListParams {
  /** 页码（从 1 开始，与项目既有约定一致） */
  page?: number;
  /** 每页数量 */
  per_page?: number;
}

const agentApi = {
  /**
   * 分页查询 agent 列表（openapi GET /agent/list）。
   * 数据边界防御：items 非数组时降级为空数组（对齐 mcp.ts / skill.ts 模式）。
   */
  list(params?: AgentListParams): Promise<PaginatedResult<AgentApiDTO>> {
    return http
      .get<PaginatedResult<AgentApiDTO>>(AGENT_PATHS.list, { params })
      .then((r) => {
        const data = r.data;
        return {
          items: Array.isArray(data?.items) ? data.items : [],
          total: data?.total ?? 0,
          page: data?.page ?? 0,
          per_page: data?.per_page ?? 0,
          total_pages: data?.total_pages ?? 0,
        };
      });
  },

  /** 查询单个 agent 详情（openapi GET /agent/{id}，返回 AgentMeta） */
  getById(id: string): Promise<AgentApiDTO> {
    return http.get<AgentApiDTO>(AGENT_PATHS.one(id)).then((r) => r.data);
  },

  /** 创建 agent 定义（openapi POST /agent/create，返回新建 AgentMeta） */
  create(payload: CreateAgentRequest): Promise<AgentApiDTO> {
    return http.post<AgentApiDTO>(AGENT_PATHS.create, payload).then((r) => r.data);
  },

  /** 更新 agent 定义（openapi PUT /agent/{id}，全字段可选；enabled 为唯一启停入口） */
  update(id: string, payload: UpdateAgentRequest): Promise<AgentApiDTO> {
    return http.put<AgentApiDTO>(AGENT_PATHS.one(id), payload).then((r) => r.data);
  },

  /** 删除 agent 定义（openapi DELETE /agent/{id}：软删，返回被删对象） */
  remove(id: string): Promise<AgentApiDTO> {
    return http.delete<AgentApiDTO>(AGENT_PATHS.one(id)).then((r) => r.data);
  },
};

export { agentApi, AGENT_PATHS };
export type { AgentListParams };