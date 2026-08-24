// 租户接口路径声明：分页列表 / 查单条 / 新增 / 编辑 / 删除。经 axios，后端裸返回。
// 决策依据：ADR-010 §2/§3、docs/external/openapi.yaml。
// 权限：create/update/remove 为 super_admin（x-auth），页面/路由层已做入口限制，接口 403 兜底。
import type {
  TenantApiDTO,
  CreateTenantRequest,
  UpdateTenantRequest,
  RebindUserRequest,
} from '@/schemas/tenant';
import type { UserApiDTO } from '@/schemas/user';
import type { PaginatedResult } from '@/schemas/common';
import { http } from './base';

const TENANT_PATHS = {
  list: '/tenant/list',
  create: '/tenant/create',
  one: (id: string) => `/tenant/${id}`,
  rebindUser: '/tenant/rebind-user',
} as const;

/** 租户列表查询参数（openapi GET /tenant/list：page/per_page/status 过滤） */
interface TenantListParams {
  /** 页码（从 1 开始，与项目既有约定一致） */
  page?: number;
  /** 每页数量 */
  per_page?: number;
  /** 过滤字段（等值匹配） */
  status?: string;
}

const tenantApi = {
  /**
   * 分页查询租户列表（openapi GET /tenant/list）。
   * 数据边界防御：items 非数组时降级为空数组（对齐 mcp/skill/agent 模式）。
   */
  list(params?: TenantListParams): Promise<PaginatedResult<TenantApiDTO>> {
    return http
      .get<PaginatedResult<TenantApiDTO>>(TENANT_PATHS.list, { params })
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

  /** 查询单个租户（openapi GET /tenant/{id}，返回 TenantApiDTO） */
  getById(id: string): Promise<TenantApiDTO> {
    return http.get<TenantApiDTO>(TENANT_PATHS.one(id)).then((r) => r.data);
  },

  /** 创建租户（openapi POST /tenant/create，返回新建 TenantApiDTO；x-auth: super_admin） */
  create(payload: CreateTenantRequest): Promise<TenantApiDTO> {
    return http.post<TenantApiDTO>(TENANT_PATHS.create, payload).then((r) => r.data);
  },

  /** 更新租户（openapi PUT /tenant/{id}，全字段可选；x-auth: super_admin） */
  update(id: string, payload: UpdateTenantRequest): Promise<TenantApiDTO> {
    return http.put<TenantApiDTO>(TENANT_PATHS.one(id), payload).then((r) => r.data);
  },

  /** 删除租户（openapi DELETE /tenant/{id}，返回被删对象；x-auth: super_admin） */
  remove(id: string): Promise<TenantApiDTO> {
    return http.delete<TenantApiDTO>(TENANT_PATHS.one(id)).then((r) => r.data);
  },

  /**
   * 变更用户租户绑定（openapi POST /tenant/rebind-user，返回被变更用户；x-auth: super_admin）。
   * 仅超级管理员跨租户平台操作；仅修改用户 tenant_id，不涉及角色等其它字段。
   */
  rebindUser(payload: RebindUserRequest): Promise<UserApiDTO> {
    return http.post<UserApiDTO>(TENANT_PATHS.rebindUser, payload).then((r) => r.data);
  },
};

export { tenantApi, TENANT_PATHS };
export type { TenantListParams };
