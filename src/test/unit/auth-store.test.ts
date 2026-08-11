// useAuthStore 测试：login/logout/bootstrap + localStorage 持久化。
// 自建内存 localStorage（不依赖 jsdom 环境注入），每个 it 前重置避免串扰。
import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';

vi.mock('@/services/auth', () => ({
  authService: {
    login: vi.fn(),
  },
}));

function createLocalStorageMock(): Storage {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
    removeItem: (key: string) => { store.delete(key); },
    clear: () => { store.clear(); },
    get length() { return store.size; },
    key: (index: number) => Array.from(store.keys())[index] ?? null,
  } as Storage;
}

import { useAuthStore } from '@/stores/auth';
import { authService } from '@/services/auth';
import { AUTH_TOKEN_KEY, AUTH_USER_KEY } from '@/schemas/auth';
import type { LoginResponse } from '@/schemas/auth';

function makeLoginResponse(): LoginResponse {
  return {
    token: 'jwt-token-xyz',
    expires_in: 3600,
    user: {
      id: 'u1',
      tenant_id: 't1',
      username: 'alice',
      role: 'admin',
      status: 'active',
      created_at: 1723334400000,
      updated_at: 1723334400000,
    },
  };
}

describe('useAuthStore', () => {
  beforeAll(() => {
    vi.stubGlobal('localStorage', createLocalStorageMock());
  });

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useAuthStore.setState({ token: null, user: null, isAuthenticated: false });
  });

  it('login 成功应写 localStorage + 更新 state', async () => {
    const res = makeLoginResponse();
    vi.mocked(authService.login).mockResolvedValue(res);

    await useAuthStore.getState().login({ username: 'alice', password: 'pw' });

    const state = useAuthStore.getState();
    expect(state.token).toBe(res.token);
    expect(state.user).toEqual(res.user);
    expect(state.isAuthenticated).toBe(true);
    expect(localStorage.getItem(AUTH_TOKEN_KEY)).toBe(res.token);
    expect(JSON.parse(localStorage.getItem(AUTH_USER_KEY) ?? '{}')).toEqual(res.user);
  });

  it('login 失败应 throw 且不写 localStorage / 不改 state', async () => {
    vi.mocked(authService.login).mockRejectedValue(new Error('凭证错误'));

    await expect(
      useAuthStore.getState().login({ username: 'a', password: 'b' }),
    ).rejects.toThrow('凭证错误');

    const state = useAuthStore.getState();
    expect(state.isAuthenticated).toBe(false);
    expect(state.token).toBeNull();
    expect(localStorage.getItem(AUTH_TOKEN_KEY)).toBeNull();
    expect(localStorage.getItem(AUTH_USER_KEY)).toBeNull();
  });

  it('logout 应清 localStorage + 重置 state', async () => {
    // 先登录置态
    vi.mocked(authService.login).mockResolvedValue(makeLoginResponse());
    await useAuthStore.getState().login({ username: 'a', password: 'b' });

    useAuthStore.getState().logout();

    const state = useAuthStore.getState();
    expect(state.token).toBeNull();
    expect(state.user).toBeNull();
    expect(state.isAuthenticated).toBe(false);
    expect(localStorage.getItem(AUTH_TOKEN_KEY)).toBeNull();
    expect(localStorage.getItem(AUTH_USER_KEY)).toBeNull();
  });

  it('bootstrap 应从 localStorage 同步恢复登录态', () => {
    const res = makeLoginResponse();
    localStorage.setItem(AUTH_TOKEN_KEY, res.token);
    localStorage.setItem(AUTH_USER_KEY, JSON.stringify(res.user));

    useAuthStore.getState().bootstrap();

    const state = useAuthStore.getState();
    expect(state.token).toBe(res.token);
    expect(state.user).toEqual(res.user);
    expect(state.isAuthenticated).toBe(true);
  });

  it('bootstrap localStorage 为空时应保持未登录', () => {
    useAuthStore.getState().bootstrap();

    const state = useAuthStore.getState();
    expect(state.isAuthenticated).toBe(false);
    expect(state.token).toBeNull();
    expect(state.user).toBeNull();
  });

  it('bootstrap user JSON 损坏时应清残留并视为未登录', () => {
    localStorage.setItem(AUTH_TOKEN_KEY, 'jwt');
    localStorage.setItem(AUTH_USER_KEY, '{not-json');

    useAuthStore.getState().bootstrap();

    const state = useAuthStore.getState();
    expect(state.isAuthenticated).toBe(false);
    expect(state.token).toBeNull();
    // 损坏时清残留
    expect(localStorage.getItem(AUTH_TOKEN_KEY)).toBeNull();
  });
});
