# 步骤 5：路由与菜单（仅 super_admin）

> 文件：`src/router/routes.tsx`、`src/pages/layout/menu.tsx`
> 依赖：[步骤 4](./04-page.md)

## 目标

注册 `/model` 受保护路由（包 `RequireRole(['super_admin'])`）与侧边栏「模型管理」菜单项（`roles: ['super_admin']`），与 `/llm/*` 后端 `x-auth: super_admin` 对齐；复用既有 `RequireRole` 组件与菜单 `roles` 过滤。

## 模块结构

```
src/router/routes.tsx          ← 修改
src/pages/layout/menu.tsx      ← 修改
src/router/RequireRole.tsx     ← 已有（复用，零改动）
```

## 核心定义（伪代码）

```tsx
// src/router/routes.tsx
import ModelManagePage from '@/pages/model';

const routes: RouteObject[] = [
  // ... 既有
  {
    path: 'model',
    element: (
      <RequireRole roles={['super_admin']}>
        <ModelManagePage />
      </RequireRole>
    ),
  },
  // ... 其余
];
```

```tsx
// src/pages/layout/menu.tsx
import { IconGridView } from '@douyinfe/semi-icons';

export const PAGE_ITEMS: MenuItem[] = [
  // ... 既有
  {
    itemKey: '/model',
    text: '模型管理',
    icon: <IconGridView size="large" />,
    roles: ['super_admin'],
  },
];
```

## 调用关系

```
侧边栏菜单(itemKey='/model'，super_admin 可见) ─► 点击 ─► 路由 /model ─► RequireRole(super_admin) ─► ModelManagePage
```

## 设计要点

1. 路由与菜单双重拦截：入口层 `menu.tsx` 按 `roles` 隐藏非超管菜单项，路由层 `RequireRole` 对直接敲 URL 的非授权用户重定向 `/`（authenticate 走 RequireAuth）。非授权即便绕过也被后端接口 `403` 二次兜底。
2. 图标选 `IconGridView`（Semi 内置，网格语义贴近卡片列表），与 tenant/user 用 Semi stroked 图标系列保持一致性；不新增 svg 资源。
3. `roles` 语义注释与 ADR-010 §2 对齐（`/llm/*` 全部 `super_admin` 已在 menu 注释位更新引用）。
4. 菜单顺序：放在「用户管理」之后、操作菜单之前，与管理域（tenant/user）相邻，保持管理类靠后收敛。