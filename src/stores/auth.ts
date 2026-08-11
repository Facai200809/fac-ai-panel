// auth 状态管理：登录态单一真相源。token/user 持久化到 localStorage（key 前缀 fac_ai_panel_）。
// bootstrap() 同步从 localStorage 恢复（App.tsx 挂载调一次，避免刷新闪烁跳登录）。
// 决策依据：ADR-004 §1/§4。
import { create } from 'zustand';
import type { User, LoginRequest, LoginResponse } from '@/schemas/auth';
import { AUTH_TOKEN_KEY, AUTH_USER_KEY } from '@/schemas/auth';
import { authService } from '@/services/auth';

interface AuthState {
  /** JWT token（null 表示未登录） */
  token: string | null;
  /** 当前用户（公开字段，不含 password） */
  user: User | null;
  /** 是否已登录（派生：token 非空） */
  isAuthenticated: boolean;

  /** 登录：调 service → 成功写 localStorage + 更新 state；失败 throw */
  login: (credentials: LoginRequest) => Promise<void>;
  /** 登出：清 localStorage + 重置 state */
  logout: () => void;
  /** 启动时从 localStorage 同步恢复登录态（App 挂载调一次） */
  bootstrap: () => void;
}

/** 把 user 对象写入 localStorage（JSON 序列化） */
function persistAuth(token: string, user: User): void {
  localStorage.setItem(AUTH_TOKEN_KEY, token);
  localStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));
}

/** 清除 localStorage 的 token / user */
function clearAuth(): void {
  localStorage.removeItem(AUTH_TOKEN_KEY);
  localStorage.removeItem(AUTH_USER_KEY);
}

/** 从 localStorage 同步读取 token / user（user 解析失败降级为 null） */
function readPersisted(): { token: string | null; user: User | null } {
  const token = localStorage.getItem(AUTH_TOKEN_KEY);
  const userRaw = localStorage.getItem(AUTH_USER_KEY);
  if (!token || !userRaw) return { token: null, user: null };
  try {
    const user = JSON.parse(userRaw) as User;
    return { token, user };
  } catch {
    // user JSON 损坏：视为未登录，清残留避免脏数据反复触发解析失败
    clearAuth();
    return { token: null, user: null };
  }
}

const useAuthStore = create<AuthState>()((set) => ({
  token: null,
  user: null,
  isAuthenticated: false,

  async login(credentials) {
    const res: LoginResponse = await authService.login(credentials);
    persistAuth(res.token, res.user);
    set({ token: res.token, user: res.user, isAuthenticated: true });
  },

  logout() {
    clearAuth();
    set({ token: null, user: null, isAuthenticated: false });
  },

  bootstrap() {
    const { token, user } = readPersisted();
    set({ token, user, isAuthenticated: !!token });
  },
}));

export { useAuthStore };
export type { AuthState };
