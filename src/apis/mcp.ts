// MCP 接口路径声明：注册 / 分页列表 / 查单条 / 删除 / 启停 / 重新握手。经 axios，后端裸返回。
// 决策依据：ADR-007 §2、ADR-003。
import type { McpApiDTO, CreateMcpRequest } from '@/schemas/mcp';
import type { PaginatedResult } from '@/schemas/common';
import { http } from './base';

const MCP_PATHS = {
  create: '/mcp/create',
  list: '/mcp/list',
  one: (id: string) => `/mcp/${id}`,
  enable: (id: string) => `/mcp/${id}/enable`,
  disable: (id: string) => `/mcp/${id}/disable`,
  inspect: (id: string) => `/mcp/${id}/inspect`,
} as const;

/** 列表查询参数（openapi GET /mcp/list） */
interface McpListParams {
  /** 页码（从 1 开始，与项目既有 conversation/message 约定一致） */
  page?: number;
  /** 每页数量 */
  per_page?: number;
}

const mcpApi = {
  /**
   * 注册 MCP server（openapi POST /mcp/create：连接测试 + 加密落库）。
   * 失败（连接不通 / 认证失败）由拦截器规范化为 Error 上抛，绝不假成功。
   */
  create(data: CreateMcpRequest): Promise<McpApiDTO> {
    return http.post<McpApiDTO>(MCP_PATHS.create, data).then((r) => r.data);
  },

  /**
   * 分页查询 MCP server 列表（openapi GET /mcp/list）。
   * 数据边界防御：items 非数组时降级为空数组，避免脏数据崩溃（对齐 message.ts 模式）。
   */
  list(params?: McpListParams): Promise<PaginatedResult<McpApiDTO>> {
    return http
      .get<PaginatedResult<McpApiDTO>>(MCP_PATHS.list, { params })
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

  /** 查询单条 MCP server 详情 */
  getById(id: string): Promise<McpApiDTO> {
    return http.get<McpApiDTO>(MCP_PATHS.one(id)).then((r) => r.data);
  },

  /** 删除 MCP server（openapi DELETE /mcp/{id}，返回被删对象） */
  remove(id: string): Promise<McpApiDTO> {
    return http.delete<McpApiDTO>(MCP_PATHS.one(id)).then((r) => r.data);
  },

  /** 启用 MCP server（openapi PUT /mcp/{id}/enable，返回启停后的最新 DTO） */
  enable(id: string): Promise<McpApiDTO> {
    return http.put<McpApiDTO>(MCP_PATHS.enable(id)).then((r) => r.data);
  },

  /** 停用 MCP server（openapi PUT /mcp/{id}/disable，返回启停后的最新 DTO） */
  disable(id: string): Promise<McpApiDTO> {
    return http.put<McpApiDTO>(MCP_PATHS.disable(id)).then((r) => r.data);
  },

  /** 重新握手（openapi GET /mcp/{id}/inspect：连接测试 + 刷新 status/last_error 等状态） */
  inspect(id: string): Promise<McpApiDTO> {
    return http.get<McpApiDTO>(MCP_PATHS.inspect(id)).then((r) => r.data);
  },
};

export { mcpApi, MCP_PATHS };
export type { McpListParams };