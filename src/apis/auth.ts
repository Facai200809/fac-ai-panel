// 登录接口路径声明：POST /auth/login。后端裸返回 LoginResponse（无包装）。
// 登录请求不带 Authorization（登录前 localStorage 无 token，请求拦截器天然不加）。
// 决策依据：ADR-004 §2。
import type { LoginRequest, LoginResponse, User } from '@/schemas/auth';
import { http } from './base';

const AUTH_PATHS = {
  login: '/auth/login',
  current: '/auth/current',
} as const;

const authApi = {
  /** 登录：校验密码并签发 JWT。失败由 axios 拦截器规范化为 Error 上抛。 */
  login(req: LoginRequest): Promise<LoginResponse> {
    return http.post<LoginResponse>(AUTH_PATHS.login, req).then((r) => r.data);
  },
  /** 查询当前登录用户信息。失败由 axios 拦截器规范化为 Error 上抛。 */
  current(): Promise<User> {
    return http.get<User>(AUTH_PATHS.current).then((r) => r.data);
  },
};

export { authApi, AUTH_PATHS };
