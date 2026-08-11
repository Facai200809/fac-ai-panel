// auth 领域纯类型 / DTO。叶子模块，无逻辑无副作用，禁止 import 任何上层。
// 字段命名遵循后端 openapi 约定（snake_case）。
// 决策依据：docs/external/openapi.yaml

/** 用户角色（对应 openapi UserRole enum） */
type UserRole = string;

/** 用户（对应 openapi User schema，不含敏感字段） */
interface User {
  id: string;
  tenant_id: string;
  username: string;
  role: UserRole;
  status: string;
  created_at: number;
  updated_at: number;
  display_name?: string | null;
  email?: string | null;
  phone?: string | null;
  group_id?: string | null;
}

/** 登录请求（对应 openapi LoginRequest） */
interface LoginRequest {
  username: string;
  password: string;
}

/** 登录响应（对应 openapi LoginResponse） */
interface LoginResponse {
  token: string;
  expires_in: number;
  user: User;
}

// localStorage key（单一来源，供 apis/base.ts 拦截器与 stores/auth.ts 持久化共用，避免重复与循环依赖）
const AUTH_TOKEN_KEY = 'fac_ai_panel_token';
const AUTH_USER_KEY = 'fac_ai_panel_user';

export type { UserRole, User, LoginRequest, LoginResponse };
export { AUTH_TOKEN_KEY, AUTH_USER_KEY };
