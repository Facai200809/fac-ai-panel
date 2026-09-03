// apis/media.ts
// 产物媒体二进制拉取：走原生 fetch（取 ArrayBuffer → Blob），不经 axios（二进制 + 需原始 buffer）。
// media URL 由 API_BASE_URL（./base）拼接；path 为 workspace 相对路径，按段 encodeURIComponent 保留嵌套目录。
// 鉴权头与 axios 拦截器一致（Bearer token）；401 行为与 base.ts 对齐（清登录态 + 跳登录页）。
// 决策依据：ADR-012 决策 4、ADR-004（JWT）。
import { API_BASE_URL } from './base';
import { AUTH_TOKEN_KEY, AUTH_USER_KEY } from '@/schemas/auth';

/** 把 workspace 相对路径按段 URL 编码（保留 "/" 用于嵌套目录，避免整体 encode 后丢失层级） */
function encodePath(path: string): string {
  return path.split('/').map((seg) => encodeURIComponent(seg)).join('/');
}

/**
 * 带 JWT 拉取产物二进制并转 Blob。
 * - 鉴权头：`Authorization: Bearer <token>`（与 axios 拦截器一致）
 * - 失败：HTTP 非 2xx → throw Error（401 时清登录态并跳登录页，与 base.ts 一致）
 * @param conversationId 会话 ID（media URL 路径段）
 * @param path workspace 相对路径（如 "data.json" / "sub/foo.docx"）
 * @param token Bearer token（由调用方从 auth-store 传入，保持可单测）
 */
async function fetchArtifactBlob(conversationId: string, path: string, token: string): Promise<Blob> {
  const url = `${API_BASE_URL}/media/${conversationId}/${encodePath(path)}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    if (res.status === 401) {
      localStorage.removeItem(AUTH_TOKEN_KEY);
      localStorage.removeItem(AUTH_USER_KEY);
      if (!window.location.pathname.startsWith('/login')) {
        window.location.href = '/login';
      }
      throw new Error('登录已失效，请重新登录');
    }
    throw new Error(`产物下载失败（${res.status}）`);
  }
  return new Blob([await res.arrayBuffer()]);
}

export { fetchArtifactBlob };
