// MCP 业务编排：透传 apis/mcp。service 不持有状态、不读写 localStorage（持久化归 store），
// 保持无状态 / 可单测（对齐 services/auth.ts）。决策依据：ADR-007 §2。
import type { McpApiDTO, CreateMcpRequest } from '@/schemas/mcp';
import type { PaginatedResult } from '@/schemas/common';
import { mcpApi } from '@/apis/mcp';
import type { McpListParams } from '@/apis/mcp';

const mcpService = {
  /** 注册 MCP server（连接测试 + 加密落库）。失败上抛，不假成功。 */
  create(data: CreateMcpRequest): Promise<McpApiDTO> {
    return mcpApi.create(data);
  },

  /** 分页查询列表 */
  list(params?: McpListParams): Promise<PaginatedResult<McpApiDTO>> {
    return mcpApi.list(params);
  },

  /** 查询单条详情 */
  getById(id: string): Promise<McpApiDTO> {
    return mcpApi.getById(id);
  },

  /** 删除 MCP server */
  remove(id: string): Promise<McpApiDTO> {
    return mcpApi.remove(id);
  },

  /** 启用 MCP server */
  enable(id: string): Promise<McpApiDTO> {
    return mcpApi.enable(id);
  },

  /** 停用 MCP server */
  disable(id: string): Promise<McpApiDTO> {
    return mcpApi.disable(id);
  },

  /** 重新握手（连接测试 + 刷新状态） */
  inspect(id: string): Promise<McpApiDTO> {
    return mcpApi.inspect(id);
  },
};

export { mcpService };