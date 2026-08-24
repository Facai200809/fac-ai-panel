// 租户业务编排：透传 apis/tenant。service 不持有状态、不读写 localStorage（持久化归 store），
// 保持无状态 / 可单测（对齐 services/mcp.ts / services/skill.ts / services/agent.ts）。决策依据：ADR-010 §3。
import type {
  TenantApiDTO,
  CreateTenantRequest,
  UpdateTenantRequest,
  RebindUserRequest,
} from '@/schemas/tenant';
import type { UserApiDTO } from '@/schemas/user';
import type { PaginatedResult } from '@/schemas/common';
import { tenantApi } from '@/apis/tenant';
import type { TenantListParams } from '@/apis/tenant';

const tenantService = {
  /** 分页查询租户列表 */
  list(params?: TenantListParams): Promise<PaginatedResult<TenantApiDTO>> {
    return tenantApi.list(params);
  },

  /** 查询单个租户详情 */
  getById(id: string): Promise<TenantApiDTO> {
    return tenantApi.getById(id);
  },

  /** 创建租户 */
  create(payload: CreateTenantRequest): Promise<TenantApiDTO> {
    return tenantApi.create(payload);
  },

  /** 更新租户（全字段可选） */
  update(id: string, payload: UpdateTenantRequest): Promise<TenantApiDTO> {
    return tenantApi.update(id, payload);
  },

  /** 删除租户 */
  remove(id: string): Promise<TenantApiDTO> {
    return tenantApi.remove(id);
  },

  /** 变更用户租户绑定（仅 super_admin 跨租户平台操作；仅修改用户 tenant_id） */
  rebindUser(payload: RebindUserRequest): Promise<UserApiDTO> {
    return tenantApi.rebindUser(payload);
  },
};

export { tenantService };
