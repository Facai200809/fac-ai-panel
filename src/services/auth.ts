// auth 业务编排：login 转调 apis。service 不持有状态、不读写 localStorage（持久化归 store），
// 保持无状态 / 可单测。决策依据：ADR-004 §4。
import type { LoginRequest, LoginResponse } from '@/schemas/auth';
import { authApi } from '@/apis/auth';

const authService = {
  /**
   * 登录：调 authApi.login，返回 LoginResponse。
   * 失败由 axios 拦截器规范化为 Error 上抛（业务层不 try-catch 网络错误）。
   * 不写 localStorage、不改 store——持久化与状态归 stores/auth.ts。
   */
  async login(credentials: LoginRequest): Promise<LoginResponse> {
    return authApi.login(credentials);
  },
};

export { authService };
