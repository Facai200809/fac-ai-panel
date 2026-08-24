# 用户管理行为契约

> 本契约描述用户管理领域（`schemas/user.ts`、`apis/user.ts`、`services/user.ts`、`pages/user/`）对外暴露的确定性行为。
> 决策依据见 [decisions/010-tenant-user-management.md](../decisions/010-tenant-user-management.md)。
> 接口对齐真实后端 openapi（`docs/external/openapi.yaml`）：创建 `POST /user/create`、分页 `GET /user/list`、查单条 `GET /user/{id}`、更新 `PUT /user/{id}`、删除 `DELETE /user/{id}`。
> 权限：**`super_admin` + `tenant_admin`**（`x-auth`，admin 门槛），路由 / 菜单双入口拦截 + 接口 403 兜底。

## 模块职责

- **schemas/user.ts**：用户领域纯类型（`UserRole` / `UserApiDTO` / `CreateUserRequest` / `UpdateUserRequest` + `ROLE_LABELS` 常量），无逻辑无副作用；字段命名遵循后端 `snake_case` 约定。
- **apis/user.ts**：用户接口路径声明（`POST /user/create`、`GET /user/list`、`GET /user/{id}`、`PUT /user/{id}`、`DELETE /user/{id}`），入参 / 返回引用 schemas；经统一 axios 实例（`apis/base.ts`），后端裸返回。
- **services/user.ts**：业务编排层，透传 apis；错误 `throw new Error` 上抛；**不持有状态**。
- **pages/user/index.tsx**：用户管理页，Semi `Table` 列表 + `Form` 新增/编辑共用弹窗 + `Modal.confirm` 删除二次确认 + `FEmpty` 空态；数据经 `userService`（pages 不直接依赖 apis）。另经 `tenantService` 提供「调整租户」入口（仅 `super_admin` 可见，跨租户平台操作，见 spec/tenant.md）。

## 对外导出（契约标识符）

### schemas

- `UserRole`（type：`'super_admin' | 'tenant_admin' | 'user'` 字面量联合）—— 对齐 openapi `UserRole`，可赋值给 `schemas/auth.ts` 的 string `UserRole`
- `UserApiDTO`（interface：`id` / `tenant_id` / `username` / `display_name` / `email` / `phone` / `group_id` / `role` / `status` / `created_at` / `updated_at`）—— 不含 `password_hash` 等敏感字段
- `CreateUserRequest`（interface：`username` / `password` / `role` / `status` 必填；`display_name?` / `email?` / `phone?` / `group_id?` 可空）
- `UpdateUserRequest`（interface：全字段可空；`password` 传值即改密，留空不改）
- `ROLE_LABELS`（`Record<UserRole, string>` 常量）：`super_admin`→超级管理员、`tenant_admin`→租户管理员、`user`→普通用户

### apis

- `userApi.create(data: CreateUserRequest)` → `UserApiDTO`（`x-auth: admin`）
- `userApi.list(params?: UserListParams)` → `PaginatedResult<UserApiDTO>`（`items` 非数组时降级为空数组）
- `userApi.getById(id: string)` → `UserApiDTO`
- `userApi.update(id: string, data: UpdateUserRequest)` → `UserApiDTO`（`x-auth: admin`）
- `userApi.remove(id: string)` → `UserApiDTO`（返回被删对象；`x-auth: admin`）

### services

- `userService.create / list / getById / update / remove`（透传 `userApi`；**不**持有状态）

### pages

- `UserPage`（`React.FC`）：列表 + 新增/编辑 + 删除；数据经 `userService`；操作列「调整租户」入口（仅 `super_admin` 可见，经 `tenantService`）。

## 关键行为约定

### 权限

- **MUST** `/user/*` 需 `super_admin` + `tenant_admin`：路由经 `RequireRole roles=['super_admin','tenant_admin']` 拦截、菜单项带 `roles` 过滤。
- **MUST** 前端不解析 JWT，角色只从 `stores/auth.user.role` 读取。
- **MUST** 非授权角色即使绕过入口直达 URL，也被 `RequireRole` 重定向；后端接口仍 403 兜底。

### 数据边界

- **MUST** 所有 ID 按 `string` 处理（雪花 ID，禁止转 Number）。
- **MUST** `created_at` / `updated_at` 为 int64 epoch（秒），页面负责格式化为可读时间，服务层保持裸数字。
- **MUST** `apis/user.ts` 的 `list` 沿用 `PaginatedResult` 守卫（`items` 非数组降级为空数组）。
- **MUST** `group_id` 本期不用于筛选：`UserListParams` 预留入参类型，但页面不发送、不提供组筛选 UI（待用户组管理落地，ADR-010 范围边界）。

### 页面交互

- **MUST NOT** 假成功：创建 / 更新 / 删除失败时页面展示后端错误（`Toast.error`），弹窗不关闭、输入保留。
- **MUST** 删除需 `Modal.confirm` 二次确认。
- **MUST** 角色列经 `f-status-tag` 渲染（注入角色映射：`super_admin`→超级管理员/红、`tenant_admin`→租户管理员/蓝、`user`→普通用户/绿，未知回退原文）；状态列用默认状态映射。
- **MUST** 新增 / 编辑共用一套 Modal+Form；新增必填 `username` / `password` / `role` / `status`；编辑时 `username` 禁用、`password` 留空即不改密（不并入 payload）。
- **MUST** 操作列「调整租户」入口仅 `super_admin` 可见（按 `stores/auth.user.role` 判定）；点击后弹窗经 `tenantService.list` 拉取租户候选，确认后经 `tenantService.rebindUser` 提交，成功刷新列表；该操作仅改 `tenant_id`（见 spec/tenant.md「变更用户租户绑定」）。

### 分层

- **MUST** 依赖方向：`schemas/user.ts`（叶子）← `apis/user.ts` ← `services/user.ts` ← `pages/user/`。
- **MUST NOT** pages 直接依赖 apis。
- **MUST NOT** schemas import 任何上层。

## 边界条件

- **列表为空 / 后端返回脏分页**：`items` 非数组时降级空数组，不崩溃；空列表展示 `FEmpty`。
- **删除后当前页删空**：删除成功后刷新当前页（`loadList()`）。
- **类型收窄**：禁止 `as any` / `as unknown as` / `@ts-ignore`。
- **状态 / 角色未知值**：未知取值回退展示原文，不报错。

## 未覆盖（留待后续）

- **用户组 / 日志管理**：属独立管理域，另立工作项（ADR-010 范围边界）。
- **按用户组筛选**：`/user/list` 的 `group_id` 过滤待用户组管理落地后接入。
