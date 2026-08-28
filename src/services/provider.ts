// 提供方业务编排：透传 apis/provider。service 不持有状态、不读写 localStorage（持久化归 store），
// 保持无状态 / 可单测（对齐 services/mcp.ts / services/skill.ts / services/agent.ts）。决策依据：ADR-011 §4。
import type { ProviderApiDTO, CreateProviderRequest, UpdateProviderRequest } from '@/schemas/provider';
import type { PaginatedResult } from '@/schemas/common';
import { providerApi } from '@/apis/provider';
import type { ProviderListParams } from '@/apis/provider';

const providerService = {
  /** 分页查询提供方列表 */
  list(params?: ProviderListParams): Promise<PaginatedResult<ProviderApiDTO>> {
    return providerApi.list(params);
  },

  /** 创建提供方 */
  create(payload: CreateProviderRequest): Promise<ProviderApiDTO> {
    return providerApi.create(payload);
  },

  /** 更新提供方（全字段可选；api_key 提供时重加密落库） */
  update(id: string, payload: UpdateProviderRequest): Promise<ProviderApiDTO> {
    return providerApi.update(id, payload);
  },

  /** 删除提供方 */
  remove(id: string): Promise<ProviderApiDTO> {
    return providerApi.remove(id);
  },
};

export { providerService };