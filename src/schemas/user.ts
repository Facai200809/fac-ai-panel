// 用户管理的纯类型契约：UserRole / UserApiDTO / CreateUserRequest / UpdateUserRequest / ROLE_LABELS。
// 叶子模块：只放类型与纯常量，不 import 任何业务上层，无逻辑无副作用。
// 决策依据：ADR-010 §3、docs/external/openapi.yaml（components.schemas.User 系）。

/**
 * 用户角色（对应 openapi UserRole：静态三角色）。
 * 字面量联合可静态收窄，可赋值给 schemas/auth.ts 的 string UserRole，无契约冲突。
 */
export type UserRole = 'super_admin' | 'tenant_admin' | 'user';

/** 用户响应 DTO（对应 openapi User；不含 password_hash 等敏感字段） */
export interface UserApiDTO {
  /** 用户 ID（雪花 ID 十进制字符串） */
  id: string;
  /** 所属租户 ID（雪花 ID 十进制字符串） */
  tenant_id: string;
  /** 登录名 */
  username: string;
  /** 显示名（可空） */
  display_name: string | null;
  /** 邮箱（可空） */
  email: string | null;
  /** 手机号（可空） */
  phone: string | null;
  /** 用户组 ID（本期仅展示，无筛选 UI，见 ADR-010 范围边界） */
  group_id: string | null;
  /** 角色 */
  role: UserRole;
  /** 状态（openapi 未约束枚举集合） */
  status: string;
  /** 创建时间戳（int64 epoch 秒） */
  created_at: number;
  /** 更新时间戳（int64 epoch 秒） */
  updated_at: number;
}

/** 创建用户请求体（对齐 openapi CreateUserRequest：username/password/role/status 必填） */
export interface CreateUserRequest {
  /** 登录名（必填） */
  username: string;
  /** 初始密码（必填） */
  password: string;
  /** 角色（必填） */
  role: UserRole;
  /** 状态（必填） */
  status: string;
  /** 显示名（可空） */
  display_name?: string | null;
  /** 邮箱（可空） */
  email?: string | null;
  /** 手机号（可空） */
  phone?: string | null;
  /** 用户组 ID（openapi int64，可空；本期不发） */
  group_id?: number | null;
}

/** 更新用户请求体（对齐 openapi UpdateUserRequest：全字段可选；password 传值即改密） */
export interface UpdateUserRequest {
  display_name?: string | null;
  email?: string | null;
  phone?: string | null;
  /** 用户组 ID（openapi int64，可空） */
  group_id?: number | null;
  /** 传值即改密，留空/undefined 不改 */
  password?: string | null;
  role?: UserRole | null;
  status?: string | null;
}

/** 角色 → 中文标签（页面渲染 / 菜单文本共用；纯常量，叶子允许） */
export const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: '超级管理员',
  tenant_admin: '租户管理员',
  user: '普通用户',
};
