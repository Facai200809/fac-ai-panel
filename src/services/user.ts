// 用户业务编排：透传 apis/user。service 不持有状态、不读写 localStorage（持久化归 store），
// 保持无状态 / 可单测（对齐 services/mcp.ts / services/skill.ts / services/agent.ts）。决策依据：ADR-010 §3。
import type {
  UserApiDTO,
  CreateUserRequest,
  UpdateUserRequest,
} from '@/schemas/user';
import type { PaginatedResult } from '@/schemas/common';
import { userApi } from '@/apis/user';
import type { UserListParams } from '@/apis/user';

const userService = {
  /** 分页查询用户列表 */
  list(params?: UserListParams): Promise<PaginatedResult<UserApiDTO>> {
    return userApi.list(params);
  },

  /** 查询单个用户详情 */
  getById(id: string): Promise<UserApiDTO> {
    return userApi.getById(id);
  },

  /** 创建用户 */
  create(payload: CreateUserRequest): Promise<UserApiDTO> {
    return userApi.create(payload);
  },

  /** 更新用户（全字段可选；password 传值即改密） */
  update(id: string, payload: UpdateUserRequest): Promise<UserApiDTO> {
    return userApi.update(id, payload);
  },

  /** 删除用户 */
  remove(id: string): Promise<UserApiDTO> {
    return userApi.remove(id);
  },
};

export { userService };
