# 步骤 05：router 守卫接线 + App.tsx bootstrap

> 文件：`src/router/RequireAuth.tsx`（新建）、`src/router/routes.tsx`（改造）、`src/App.tsx`（改造）
> 依赖：[步骤 03](./03-stores.md)（auth-store）、[步骤 04](./04-pages.md)（login 页）

---

## 目标

补齐认证闭环的最后一块：声明式路由守卫（受保护路由包裹 `RequireAuth`，未登录跳 `/login` 带 `state.from`；`/login` 反向守卫），以及 `App.tsx` 挂载时调 `bootstrap()` 同步恢复登录态（避免刷新闪烁跳登录）。

---

## 模块结构

```
src/
├── router/
│   ├── RequireAuth.tsx     ← 【新建】受保护路由守卫
│   ├── routes.tsx          ← 【改造】受保护路由包 RequireAuth；新增 /login（反向守卫）
│   └── base.ts             ← 不变
└── App.tsx                 ← 【改造】挂载调 useAuthStore.bootstrap()
```

---

## 核心定义

### 1. `src/router/RequireAuth.tsx`（新建）

```tsx
// 路由守卫：未登录重定向 /login 并带 state.from（登录后回原页）；已登录渲染 children。
// 受保护路由在路由表外包一层 <RequireAuth>。决策依据：ADR-004 §5、spec/auth.md。
import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '@/stores/auth';

interface RequireAuthProps {
  children: React.ReactNode;
}

interface RedirectState {
  from: string;
}

const RequireAuth: React.FC<RequireAuthProps> = ({ children }) => {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const location = useLocation();

  if (!isAuthenticated) {
    // 记录来源路径，登录页 navigate(state.from ?? '/')
    const state: RedirectState = { from: location.pathname + location.search };
    return <Navigate to="/login" state={state} replace />;
  }
  return <>{children}</>;
};

export default RequireAuth;
```

### 2. `src/router/routes.tsx`（改造）

```tsx
// routes 列表。受保护路由经 <RequireAuth> 包裹；/login 反向守卫（已登录跳 /）。
import type { RouteObject } from 'react-router-dom';
import { Navigate } from 'react-router-dom';
import LayoutPage from '@/pages/layout';
import ChatPage from '@/pages/chat';
import AgentPage from '@/pages/agent';
import SkillPage from '@/pages/skill';
import McpPage from '@/pages/mcp';
import UserPage from '@/pages/user';
import SettingsPage from '@/pages/settings';
import LoginPage from '@/pages/login';
import RequireAuth from './RequireAuth';
import { useAuthStore } from '@/stores/auth';

/** /login 反向守卫：已登录访问 /login 跳回 / */
function LoginRoute() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  return isAuthenticated ? <Navigate to="/" replace /> : <LoginPage />;
}

const routes: RouteObject[] = [
  {
    path: '/login',
    element: <LoginRoute />,
  },
  {
    path: '/',
    element: (
      <RequireAuth>
        <LayoutPage />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <Navigate to="/chat" replace /> },
      { path: 'chat', element: <ChatPage /> },
      { path: 'agent', element: <AgentPage /> },
      { path: 'skill', element: <SkillPage /> },
      { path: 'mcp', element: <McpPage /> },
      { path: 'user', element: <UserPage /> },
      { path: 'settings', element: <SettingsPage /> },
    ],
  },
];

export default routes;
```

> **守卫粒度**：在「布局壳」`LayoutPage` 外包一层 `RequireAuth`——所有子路由（chat/agent/skill/mcp/user/settings）自动受保护，新增受保护路由只需挂到该 children 下，无需逐个包。`/login` 独立于布局壳，反向守卫用 `LoginRoute` 组件封装（已登录跳 `/`）。

### 3. `src/App.tsx`（改造）

```tsx
// App 根：挂载时同步调 bootstrap() 从 localStorage 恢复登录态，再渲染路由。
// bootstrap 同步完成（localStorage API 同步），RouterProvider 渲染前 store 已是最终态，
// 避免「刷新瞬间 isAuthenticated=false → RequireAuth 跳 /login」的闪烁。决策依据：ADR-004 §5。
import { useEffect } from 'react';
import { RouterProvider } from 'react-router-dom';
import { router } from '@/router/base';
import { useAuthStore } from '@/stores/auth';
import './App.css';

function App() {
  // 挂载时恢复登录态（同步，但放 useEffect 保证只调一次且在客户端运行）
  const bootstrap = useAuthStore((s) => s.bootstrap);
  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  return <RouterProvider router={router} />;
}

export default App;
```

> **关于 bootstrap 调用时机**：`bootstrap()` 本身是同步读 localStorage + set，但放在 `useEffect` 中确保「只调一次」且在客户端运行（避免 SSR 场景的 localStorage 报错，虽本项目是纯 CSR，但保持习惯）。首次渲染时 store 默认 `isAuthenticated=false`——若担心刷新闪烁，可在模块顶层（`useAuthStore` 创建后）直接调一次 `useAuthStore.getState().bootstrap()`，让首屏渲染前 store 即为恢复态。两种方式选其一，编码阶段确认；推荐**模块顶层调用**以彻底消除闪烁：

```tsx
// 备选：模块顶层同步恢复（首屏渲染前 store 即就绪，零闪烁）
import { useAuthStore } from '@/stores/auth';
useAuthStore.getState().bootstrap(); // 模块加载时同步执行一次

function App() {
  return <RouterProvider router={router} />;
}
```

---

## 调用关系

```
应用启动
   │
   ▼
App.tsx 模块加载 / 挂载
   └─► useAuthStore.bootstrap() ─► 同步读 localStorage → set { token, user, isAuthenticated }
         │
         ▼
   <RouterProvider router={router} />
         │
         ├─ path /login  ─► <LoginRoute>
         │                     └─ isAuthenticated ? <Navigate to="/" /> : <LoginPage />
         │                          └─ login() 成功 → navigate(from ?? '/')
         │
         └─ path / (受保护)
               └─ <RequireAuth>
                     ├─ !isAuthenticated → <Navigate to="/login" state={{ from }} />
                     └─ isAuthenticated  → <LayoutPage /> → <Outlet />（chat/agent/...）
                                                      │
                                                      └─ chat 页取 token → createAgent → FAiChat
```

守卫闭环：

```
未登录访问 /chat
   └─► RequireAuth：isAuthenticated=false → Navigate /login（state.from=/chat）
         └─► LoginPage 提交 → login() 成功 → navigate('/chat')（从 state.from 恢复）

token 过期访问 /chat
   └─► RequireAuth 通过（localStorage 还有 token）→ ChatPage 加载
         └─► conversationApi.fetchList() → 后端 401
               └─► apis/base.ts 响应拦截器 → 清 localStorage + window.location.href='/login'
```

---

## 设计要点

1. **守卫包在「布局壳」外而非逐路由**：所有业务页共享 `LayoutPage`（侧边栏 + Outlet），在 `LayoutPage` 外包一层 `RequireAuth` 即保护全部子路由；新增受保护页只需挂到 children，无需重复包守卫。`/login` 独立于布局壳（登录页不显示侧边栏）。
2. **`state.from` 携带 pathname + search**：`location.pathname + location.search` 保留完整路径（含 query string），登录后精确回到原页；`replace` 避免登录页进历史栈，回退不会回到 `/login`。
3. **反向守卫用 `LoginRoute` 组件封装**：已登录访问 `/login` 跳 `/`（spec/auth.md「SHOULD 反向守卫」）。用组件而非 `<RequireAuth>` 反向逻辑，保持单一职责：`RequireAuth` 只管「未登录跳登录」，`LoginRoute` 只管「已登录跳首页」。
4. **bootstrap 时机选模块顶层（推荐）**：刷新时浏览器加载 JS → `App.tsx` 模块顶层 `useAuthStore.getState().bootstrap()` 同步执行 → 首次 React 渲染时 store 已是恢复态 → `RequireAuth` 首屏即正确判断，零闪烁。`useEffect` 方式首屏仍是 false 会闪烁一次。两种都正确，但模块顶层体验更好；编码阶段二选一并在注释说明。
5. **`apis/base.ts` 401 与守卫各司其职**：守卫处理「未登录访问受保护页」（前端已知 `isAuthenticated=false`）；401 拦截器处理「token 过期」（前端 localStorage 仍有 token 但后端已失效）。两条路径不冲突：守卫是首屏判断，401 是运行时响应，分别覆盖刷新后首次访问与 token 过期场景。
6. **`RequireAuth` 只依赖 stores/auth**：符合 `router → pages` 白名单（`RequireAuth` 在 router 层，依赖 stores）；不引入 services / components，保持守卫纯粹。
