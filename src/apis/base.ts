// axios 实例封装：base URL + JWT token 注入 + HTTP 错误规范化 + 401 登出。
// 业务层（services/stores）不重复 try-catch 网络错误，统一在此处理。
// 决策依据：ADR-003（真实后端契约）、ADR-004（JWT 认证）。
import axios from 'axios';
import { AUTH_TOKEN_KEY, AUTH_USER_KEY } from '@/schemas/auth';

// base URL：默认同源 /api，dev 时经 Vite proxy 转发到 http://localhost:8080（消除 CORS），
// 生产由 nginx 等反代同样转发。可经 VITE_API_BASE_URL 覆盖（如直连后端绝对地址）。
const API_BASE_URL: string = import.meta.env.VITE_API_BASE_URL ?? '/api';

/** 统一 axios 实例 */
const http = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
});

// 请求拦截器：注入 JWT Bearer token（从 localStorage 读，登录前为空则不加）
http.interceptors.request.use((config) => {
  const token = localStorage.getItem(AUTH_TOKEN_KEY);
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// 响应拦截器：后端裸返回业务数据（无 ApiResponse 包装），仅规范化 HTTP 错误；401 触发登出。
http.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    // 401：token 缺失 / 失效 → 清登录态并跳登录页（不依赖 stores，避免循环依赖）
    if (status === 401) {
      localStorage.removeItem(AUTH_TOKEN_KEY);
      localStorage.removeItem(AUTH_USER_KEY);
      // 避免登录页本身的 401 触发循环跳转
      if (!window.location.pathname.startsWith('/login')) {
        window.location.href = '/login';
      }
      return Promise.reject(new Error('登录已失效，请重新登录'));
    }
    // 后端可能返回不同结构的错误文本：纯文本 / {message} / {error} / {detail}
    // 逐级下沉，确保真正的后端报错透传，而不是 axios 的通用 "Request failed"。
    const data: unknown = error?.response?.data;
    let msg = '网络错误';
    if (typeof data === 'string' && data.trim()) {
      msg = data.trim();
    } else if (data && typeof data === 'object') {
      const body = data as Record<string, unknown>;
      const backend = body.message ?? body.error ?? body.detail;
      msg = backend != null ? String(backend) : (error?.message ?? msg);
    } else if (error?.message) {
      msg = error.message;
    }
    return Promise.reject(new Error(msg));
  },
);

export { http, API_BASE_URL };
