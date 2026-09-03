// fetchArtifactBlob 测试：URL 拼接（按段编码）/ Bearer 鉴权 / 非 2xx 错误（401 清态跳登录 / 500 抛错）。
// media 走原生 fetch（不经过 axios），用 vi.stubGlobal('fetch') 打桩。
// 401 分支依赖 localStorage（清登录态），故按 auth-store 测试惯例自建内存 mock 注入全局。
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fetchArtifactBlob } from '@/apis/media';
import { AUTH_TOKEN_KEY, AUTH_USER_KEY } from '@/schemas/auth';

/** 自建内存 localStorage（不依赖 jsdom/Node 注入），仅实现被测分支用到的 API */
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

describe('fetchArtifactBlob', () => {
  let lsMock: Storage;
  beforeEach(() => {
    lsMock = createLocalStorageMock();
    vi.stubGlobal('fetch', vi.fn());
    vi.stubGlobal('localStorage', lsMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('应带 Bearer token 请求 /api/media/{cid}/{path} 并返回 Blob', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
    vi.stubGlobal('fetch', fetchMock);

    const blob = await fetchArtifactBlob('123', 'sub/数据.json', 'tok');

    expect(fetchMock).toHaveBeenCalledWith('/api/media/123/sub/%E6%95%B0%E6%8D%AE.json', {
      headers: { Authorization: 'Bearer tok' },
    });
    expect(blob).toBeInstanceOf(Blob);
  });

  it('当 path 含嵌套目录时应按段编码保留 "/"', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) });
    vi.stubGlobal('fetch', fetchMock);

    await fetchArtifactBlob('1', 'a/b/c.csv', 't');

    // "a/b/c.csv" 的 "/" 不被 encode（嵌套层级保留），仅各段按需 encode
    expect(fetchMock).toHaveBeenCalledWith('/api/media/1/a/b/c.csv', expect.anything());
  });

  it('当响应 401 时应清除登录态、跳转登录页并抛出「登录已失效」', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401 }));
    lsMock.setItem(AUTH_TOKEN_KEY, 't');
    lsMock.setItem(AUTH_USER_KEY, 'u');
    const removeSpy = vi.spyOn(lsMock, 'removeItem');
    const originalLocation = window.location;
    // 模拟处于非登录页（否则不会触发跳转）
    const mockLocation = { ...window.location, pathname: '/chat' };
    Object.defineProperty(window, 'location', { configurable: true, writable: true, value: mockLocation });

    await expect(fetchArtifactBlob('1', 'a.csv', 'tok')).rejects.toThrow('登录已失效，请重新登录');

    expect(removeSpy).toHaveBeenCalledWith(AUTH_TOKEN_KEY);
    expect(removeSpy).toHaveBeenCalledWith(AUTH_USER_KEY);
    expect(mockLocation.href).toBe('/login');

    Object.defineProperty(window, 'location', { configurable: true, writable: true, value: originalLocation });
  });

  it('当响应为其他非 2xx 状态时应抛出「产物下载失败（状态码）」', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500 }));

    await expect(fetchArtifactBlob('1', 'a.csv', 'tok')).rejects.toThrow('产物下载失败（500）');
  });
});
