# 步骤 6：角色路由守卫 + 菜单按角色显隐

> 文件：`src/router/RequireRole.tsx`（新增）、`src/router/routes.tsx`（改动）、
> `src/pages/layout/menu.tsx`（改动）、`src/pages/layout/index.tsx`（改动）
> 依赖：[01-schemas](./01-schemas.md)、[05-pages](./05-pages.md)

---

## 目标

让管理入口与路由按 `user.role` 显隐/拦截：租户管理**仅 `super_admin`**，用户管理 `super_admin` + `tenant_admin`；非授权角色即便直达 URL 也被重定向，避免仅有「入口隐藏、路由可直达」的漏网。

---

## 模块结构

```
src/router/RequireRole.tsx        新增：按角色守卫
src/router/routes.tsx             改动：新增 /tenant 路由；/tenant、/user 外包 RequireRole
src/pages/layout/menu.tsx         改动：MenuItem 增可选 roles；补租户项、标用户项角色
src/pages/layout/index.tsx        改动：按角色过滤菜单项
```

---

## 核心定义

### `src/router/RequireRole.tsx`

```typescript
import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuthStore } from '@/stores/auth';
import type { UserRole } from '@/schemas/user';

interface RequireRoleProps {
  /** 允许访问的角色集合 */
  roles: readonly UserRole[];
  children: React.ReactNode;
}

/** 角色路由守卫：当前用户角色不在允许集合内则重定向 /（RequireAuth 已保证已登录）。决策依据：ADR-010 §2。 */
const RequireRole: React.FC<RequireRoleProps> = ({ roles, children }) => {
  const role = useAuthStore((s) => s.user?.role ?? null);

  // user 应为非空（外层 RequireAuth 已挡未登录）；此处兜底避免空指针
  if (role === null) {
    return <Navigate to="/login" replace />;
  }
  if (!roles.includes(role as UserRole)) {
    // 非授权：重定向首页。后端接口仍会 403 兜底（ADR-010 §2 / 权限指南五），此守卫是入口层第一道拦截
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
};

export default RequireRole;
```

### `src/router/routes.tsx`（改动）

```tsx
import TenantPage from '@/pages/tenant';
import RequireRole from './RequireRole';
// ... 既有 import 保留

children: [
  { index: true, element: <Navigate to="/chat" replace /> },
  // ... 既有 chat/agent/skill/mcp
  { path: 'mcp', element: <McpPage /> },
  {
    path: 'tenant',
    element: <RequireRole roles={['super_admin']}><TenantPage /></RequireRole>,     // 新增
  },
  {
    path: 'user',
    element: <RequireRole roles={['super_admin', 'tenant_admin']}><UserPage /></RequireRole>,
  },
  { path: 'settings', element: <SettingsPage /> },
]
```

### `src/pages/layout/menu.tsx`（改动）

```typescript
import { IconSetting, IconUser, IconBriefcase } from '@douyinfe/semi-icons';
import type { UserRole } from '@/schemas/user';

export interface MenuItem {
  itemKey: string;
  text: string;
  icon?: ReactNode;
  /** 可选：限定可见的角色；缺省则所有已登录用户可见（业务能力强约束见权限指南三-B） */
  roles?: readonly UserRole[];
}

const PAGE_ITEMS: MenuItem[] = [
  // chat / agent / skill / mcp ...（不含 roles，登陆即可见）
];

const OPERATION_ITEMS: MenuItem[] = [
  { itemKey: '/tenant',    text: '租户管理', icon: <IconBriefcase />, roles: ['super_admin'] },   // 仅超管
  { itemKey: '/user',      text: '用户管理', icon: <IconUser />,      roles: ['super_admin', 'tenant_admin'] }, // admin
  { itemKey: '/settings',  text: '设置',     icon: <IconSetting /> },
];
```

> 图标可选 `IconBriefcase` 或任选合适的 semi-icons；以项目实际可用的图标为准，不引入新依赖。

### `src/pages/layout/index.tsx`（改动）

```tsx
import { useAuthStore } from '@/stores/auth';
import type { UserRole } from '@/schemas/user';

// 在 LayoutPage 内取当前角色，过滤菜单项（roles 缺省 → 可视；限定 → 命中才可见）
const role = useAuthStore((s) => s.user?.role ?? null);
const visible = (items: MenuItem[]): MenuItem[] =>
  items.filter((it) => !it.roles || (role !== null && it.roles.includes(role as UserRole)));

// 渲染处把 {PAGE_ITEMS.map(...)} 换成 {visible(PAGE_ITEMS).map(...)}，OPERATION_ITEMS 同理
```

---

## 调用关系

```
routes.tsx ─RequireRole(roles)──> 拦截直达 /tenant、/user
menu.tsx   ─roles──> layout/index.tsx 过滤侧边栏按钮
                                    └─依赖 stores/auth.user.role + schemas/user
```

---

## 设计要点

1. **入口与路由双重防线**：仅隐藏菜单不够——非授权者可手输 URL 直达。`RequireRole` 在路由层拦截并重定向 `/`，与后端 403 兜底（ADR-010 §2 / 权限指南五）共同构成两重拦截。`role` 只从 `stores/auth.user.role` 读取，**不解析 JWT**（权限指南二）。
2. **`roles` 缺省语义 = 登陆即见**：业务能力项（chat/agent/skill/mcp）不加 `roles`，保持与权限指南三-B「人人可做」一致；仅管理项显式声明。
3. **菜单过滤保持纯函数局部化**：`visible()` 在 layout 内内联，不引入泛化权限组件，避免过度设计；`MenuItem.roles` 可空，不影响既有项。
4. **`role = null` 兜底**：RequireRole 对 `user?.role ?? null` 判空重定向登录；layout 过滤对 `roles` 限定且 role 为 null 的项直接隐藏，规避未登录闪衣柜。
5. **守卫放最内层**：`RequireRole` 包在 `RequireAuth` 之内，职责单一——认证归 RequireAuth、角色授权归 RequireRole，各管一段。