// authService 编排测试：mock apis/auth，验证 login 透传且不写 localStorage（持久化归 store）。
import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';

vi.mock('@/apis/auth', () => ({
  authApi: { login: vi.fn() },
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

import { authService } from '@/services/auth';
import { authApi } from '@/apis/auth';
import type { LoginResponse } from '@/schemas/auth';

function makeLoginResponse(): LoginResponse {
  return {
    token: 'jwt',
    expires_in: 3600,
    user: {
      id: 'u1',
      tenant_id: 't1',
      username: 'a',
      role: 'admin',
      status: 'active',
      created_at: 1,
      updated_at: 1,
    },
  };
}

describe('authService', () => {
  beforeAll(() => {
    vi.stubGlobal('localStorage', createLocalStorageMock());
  });

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('login 应透传 authApi.login 并返回 LoginResponse', async () => {
    const res = makeLoginResponse();
    vi.mocked(authApi.login).mockResolvedValue(res);

    const result = await authService.login({ username: 'a', password: 'p' });

    expect(authApi.login).toHaveBeenCalledWith({ username: 'a', password: 'p' });
    expect(result).toEqual(res);
  });

  it('login 成功后不应写 localStorage（持久化归 store）', async () => {
    vi.mocked(authApi.login).mockResolvedValue(makeLoginResponse());

    await authService.login({ username: 'a', password: 'p' });

    // service 层不持有状态、不读写 localStorage（分层约束）
    expect(localStorage.getItem('fac_ai_panel_token')).toBeNull();
    expect(localStorage.getItem('fac_ai_panel_user')).toBeNull();
  });
});
