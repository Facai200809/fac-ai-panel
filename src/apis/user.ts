// 用户接口路径声明：分页列表 / 查单条 / 新增 / 编辑 / 删除。经 axios，后端裸返回。
// 决策依据：ADR-010 §2/§3、docs/external/openapi.yaml。
// 权限：create/update/remove 为 admin（x-auth: super_admin + tenant_admin），页面/路由层已做入口限制。
import type {
  UserApiDTO,
  CreateUserRequest,
  UpdateUserRequest,
} from '@/schemas/user';
import type { PaginatedResult } from '@/schemas/common';
import { http } from './base';

const USER_PATHS = {
  list: '/user/list',
  create: '/user/create',
  one: (id: string) => `/user/${id}`,
} as const;

/** 用户列表查询参数（openapi GET /user/list：page/per_page/status 过滤） */
interface UserListParams {
  /** 页码（从 1 开始，与项目既有约定一致） */
  page?: number;
  /** 每页数量 */
  per_page?: number;
  /** 过滤字段（等值匹配） */
  status?: string;
  /** 用户组过滤（openapi 支持；本期不发，待用户组管理落地后接入，见 ADR-010 范围边界） */
  group_id?: string;
}

const userApi = {
  /**
   * 分页查询用户列表（openapi GET /user/list）。
   * 数据边界防御：items 非数组时降级为空数组（对齐 mcp/skill/agent 模式）。
   */
  list(params?: UserListParams): Promise<PaginatedResult<UserApiDTO>> {
    return http
      .get<PaginatedResult<UserApiDTO>>(USER_PATHS.list, { params })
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

  /** 查询单个用户（openapi GET /user/{id}，返回 UserApiDTO） */
  getById(id: string): Promise<UserApiDTO> {
    return http.get<UserApiDTO>(USER_PATHS.one(id)).then((r) => r.data);
  },

  /** 创建用户（openapi POST /user/create，返回新建 UserApiDTO；x-auth: admin） */
  create(payload: CreateUserRequest): Promise<UserApiDTO> {
    return http.post<UserApiDTO>(USER_PATHS.create, payload).then((r) => r.data);
  },

  /** 更新用户（openapi PUT /user/{id}，全字段可选；password 传值即改密；x-auth: admin） */
  update(id: string, payload: UpdateUserRequest): Promise<UserApiDTO> {
    return http.put<UserApiDTO>(USER_PATHS.one(id), payload).then((r) => r.data);
  },

  /** 删除用户（openapi DELETE /user/{id}，返回被删对象；x-auth: admin） */
  remove(id: string): Promise<UserApiDTO> {
    return http.delete<UserApiDTO>(USER_PATHS.one(id)).then((r) => r.data);
  },
};

export { userApi, USER_PATHS };
export type { UserListParams };
