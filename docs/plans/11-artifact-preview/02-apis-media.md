# 步骤 02：apis/media —— 带 JWT fetch 产物二进制

> 文件：`src/apis/media.ts`（新建）
> 依赖：[步骤 01](./01-deps-schemas.md)

---

## 目标

新增 `apis/media.ts`，提供 `fetchArtifactBlob(conversationId, path, token)`：带 JWT fetch `/api/media/{conversation_id}/{path}` 取回二进制并转 `Blob`，错误规范化，401 处理与 `apis/base.ts` 对齐。

---

## 模块结构

```
src/apis/
└── media.ts   ← 新建：产物二进制拉取（Layer 1，仅依赖 schemas + 全局 fetch）
```

---

## 核心定义

```ts
// src/apis/media.ts
// 产物媒体二进制拉取：走原生 fetch（取 ArrayBuffer → Blob），不经 axios（二进制 + 需原始 buffer）。
// media URL 由 API_BASE_URL（apis/base.ts）拼接；path 为 workspace 相对路径，按段 encodeURIComponent。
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
```

---

## 调用关系

```
pages/layout/use-artifact-preview.ts ── fetchArtifactBlob(cid, path, token)
        │
        ▼
fetch(`/api/media/{cid}/{encodedPath}`, { headers: { Authorization: Bearer token } })
        │
        ▼
res.ok ? new Blob([await res.arrayBuffer()]) : throw Error（401 → 清态跳登录）
```

---

## 设计要点

1. **不经 axios**：axios 拦截器默认把响应当 JSON；产物是任意二进制（可能含损坏数据 / 大文件），需 `arrayBuffer()` 原始字节，故用原生 `fetch`。token 从 `auth-store` 取后显式传入（与 ADR-004 §7 一致，service 不读 auth-store）。
2. **401 行为与 base.ts 对齐**：二进制通道也要兜住 token 失效，否则会白屏 / 报无关错误；此处复制 base.ts 的「清 localStorage + 跳登录」逻辑（两处短小重复，暂不抽公共函数，避免过度设计）。
3. **path 按段编码**：path 可能含嵌套目录（如 `sub/foo.docx`），整段 `encodeURIComponent` 会把 `/` 编码掉导致 404；按段编码保留层级。conversationId 为纯十进制字符串，无需编码。
4. **URL 根用 `API_BASE_URL`**：复用 `apis/base.ts` 导出的 base URL（默认 `/api`，dev 经 Vite proxy 转发），避免散落硬编码（coding-rule §5）。
