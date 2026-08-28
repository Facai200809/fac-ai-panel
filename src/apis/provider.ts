// 提供方接口路径声明：分页列表 / 新增 / 更新 / 删除。经 axios，后端裸返回。
// 决策依据：ADR-011 §4、docs/external/openapi.yaml（/llm/providers 系）。
// 权限：全部为 super_admin（x-auth: super_admin），页面/路由层已做入口限制，接口 403 兜底。
import type {
  ProviderApiDTO,
  CreateProviderRequest,
  UpdateProviderRequest,
} from '@/schemas/provider';
import type { PaginatedResult } from '@/schemas/common';
import { http } from './base';

/** 提供方列表查询参数（openapi GET /llm/providers） */
interface ProviderListParams {
  /** 页码（从 1 开始，与项目既有约定一致） */
  page?: number;
  /** 每页数量 */
  per_page?: number;
}

const PROVIDER_PATHS = {
  list: '/llm/providers',
  one: (id: string) => `/llm/providers/${id}`,
} as const;

const providerApi = {
  /**
   * 分页查询提供方列表（openapi GET /llm/providers；x-auth: super_admin）。
   * 数据边界防御：items 非数组时降级为空数组（对齐 mcp/skill/agent 模式）。
   */
  list(params?: ProviderListParams): Promise<PaginatedResult<ProviderApiDTO>> {
    return http
      .get<PaginatedResult<ProviderApiDTO>>(PROVIDER_PATHS.list, { params })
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

  /** 创建提供方（openapi POST /llm/providers，返回新建 ProviderApiDTO；api_key 明文入参，gateway 加密落库） */
  create(payload: CreateProviderRequest): Promise<ProviderApiDTO> {
    return http.post<ProviderApiDTO>(PROVIDER_PATHS.list, payload).then((r) => r.data);
  },

  /** 更新提供方（openapi PUT /llm/providers/{id}，全字段可选；api_key 提供时重加密落库） */
  update(id: string, payload: UpdateProviderRequest): Promise<ProviderApiDTO> {
    return http.put<ProviderApiDTO>(PROVIDER_PATHS.one(id), payload).then((r) => r.data);
  },

  /** 删除提供方（openapi DELETE /llm/providers/{id}，软删；返回被删对象） */
  remove(id: string): Promise<ProviderApiDTO> {
    return http.delete<ProviderApiDTO>(PROVIDER_PATHS.one(id)).then((r) => r.data);
  },
};

export { providerApi, PROVIDER_PATHS };
export type { ProviderListParams };