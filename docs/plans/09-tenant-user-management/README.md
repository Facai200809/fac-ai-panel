# 09-租户与用户管理（tenant-user-management）

## 目标

依据 ADR-010，落地「租户管理」（仅 `super_admin`）与「用户管理」（`super_admin` + `tenant_admin`）两个管理页，复用 mcp/agent 既有「schemas + apis + services + 页面 + 测试」范式，并让管理入口按 `user.role` 显隐。

验证命令：`npx tsc -b`（类型检查）、`npx vitest run`（测试）、`python .agents/skills/facai-selfcheck/scripts/selfcheck.py`（自检）。

## 架构总览

```
src/
├── schemas/
│   ├── tenant.ts       新增：TenantApiDTO / CreateTenantRequest / UpdateTenantRequest / 状态常量
│   └── user.ts         新增：UserRole / UserApiDTO / CreateUserRequest / UpdateUserRequest / ROLE_LABELS
├── apis/
│   ├── tenant.ts       新增：/tenant/list|create|{id} 路径与 CRUD 方法
│   └── user.ts         新增：/user/list|create|{id} 路径与 CRUD 方法
├── services/
│   ├── tenant.ts       新增：透传 tenantApi（无状态）
│   └── user.ts         新增：透传 userApi（无状态）
├── components/
│   └── f-status-tag/   新增：f- 通用「状态/角色 → Tag」渲染组件（供 tenant/user 两页共用）
├── pages/
│   ├── tenant/
│   │   ├── index.tsx           新增：租户列表 + 新增/编辑 Modal + 删除（仅 super_admin）
│   │   └── index.module.less   新增：复用 header/content/listContainer 壳
│   └── user/
│       ├── index.tsx           改写：用户列表 + 新增/编辑 Modal + 删除
│       └── index.module.less   新增（现为内联标题占位，改为壳样式）
├── router/
│   ├── routes.tsx              改动：新增 `/tenant` 路由，`/user`、`/tenant` 用 RequireRole 包裹
│   └── RequireRole.tsx         新增：按 `user.role` 控制路由访问（非授权跳首页）
└── pages/layout/
    ├── menu.tsx                改动：MenuItem 加可选 roles；补租户项，标 user 项角色
    └── index.tsx               改动：按角色过滤菜单项
```

## 步骤索引

| 步骤 | 文件 | 内容摘要 | 依赖 |
|------|------|----------|------|
| [01-schemas](./01-schemas.md) | `schemas/tenant.ts` `schemas/user.ts` | 租户/用户 DTO、创建/更新请求体、角色枚举与标签映射 | 无 |
| [02-apis](./02-apis.md) | `apis/tenant.ts` `apis/user.ts` | `/tenant/*` `/user/*` 路径声明与 CRUD 方法（分页/过滤） | 01 |
| [03-services](./03-services.md) | `services/tenant.ts` `services/user.ts` | 透传 apis，无状态可单测 | 02 |
| [04-f-status-tag](./04-f-status-tag.md) | `components/f-status-tag/` | f- 通用「状态/角色→Tag」渲染组件 | 01 |
| [05-pages](./05-pages.md) | `pages/tenant/` `pages/user/` | 两页列表 + Modal/Form CRUD + 删除确认（借用 04） | 03, 04 |
| [06-router-menu-permission](./06-router-menu-permission.md) | `router/RequireRole.tsx` `router/routes.tsx` `pages/layout/menu.tsx` `pages/layout/index.tsx` | 角色路由守卫 + 菜单按角色显隐 | 01, 05 |
| [07-tests-contract-verify](./07-tests-contract-verify.md) | `src/test/...` `spec/` `pipeline.config.yaml` | service 集成测、两页组件测、契约与 spec_mapping 同步、编译/自检验证 | 01-06 |

## 依赖关系图

```
01-schemas ──┬──> 02-apis ──> 03-services ──┬──> 05-pages ──┬──> 06-router-menu-permission
             │                              │               └──> 07-tests-contract-verify
             ├──> 04-f-status-tag ──────────┘
             └──> 06-router-menu-permission（复用 role 枚举）
```

可并行：`02-apis`、`04-f-status-tag`（均只依赖 01）；`03-services` 依赖 02；`05-pages` 依赖 03+04；`06` 依赖 01+05；`07` 依赖全部。

## 约定（继承自 coding-rule.md / ARCHITECTURE.md）

- 依赖只往下走：pages→services/apis/schemas/components；components→schemas；services→apis/schemas；apis→schemas。
- 跨模块用 `@/` 别名；类型导入用 `import type`；禁 `as any` / `as unknown as` / `@ts-ignore`。
- schemas 纯类型（叶子），放接口/类型/纯常量（`ROLE_LABELS`），不放逻辑。
- 注释中文，说明「为什么」；文件与 less 选择器 kebab-case（`styles.xxx` 自动 camelCase）。
- Semi-UI 组件优先，样式用 `var(--semi-color-*)` token，禁止硬编码六位 hex / 关键颜色散落。
- ID 一律 `string`（雪花 ID），`created_at` 为 int64 epoch（秒）数字。
- 错误向上 `throw new Error(描述)`，页面统一 Toast 兜底；401 清登录态跳登录，403/404 提示无权/不存在。