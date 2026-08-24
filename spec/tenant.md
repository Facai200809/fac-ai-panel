# 租户管理行为契约

> 本契约描述租户管理领域（`schemas/tenant.ts`、`apis/tenant.ts`、`services/tenant.ts`、`pages/tenant/`）对外暴露的确定性行为。
> 决策依据见 [decisions/010-tenant-user-management.md](../decisions/010-tenant-user-management.md)。
> 接口对齐真实后端 openapi（`docs/external/openapi.yaml`）：创建 `POST /tenant/create`、分页 `GET /tenant/list`、查单条 `GET /tenant/{id}`、更新 `PUT /tenant/{id}`、删除 `DELETE /tenant/{id}`、变更用户租户绑定 `POST /tenant/rebind-user`。
> 权限：**仅 `super_admin`**（`x-auth`），路由 / 菜单双入口拦截 + 接口 403 兜底。

## 模块职责

- **schemas/tenant.ts**：租户领域纯类型（`TenantApiDTO` / `CreateTenantRequest` / `UpdateTenantRequest` / `RebindUserRequest` + `TenantStatus` 字符串别名），无逻辑无副作用；字段命名遵循后端 `snake_case` 约定。
- **apis/tenant.ts**：租户接口路径声明（`POST /tenant/create`、`GET /tenant/list`、`GET /tenant/{id}`、`PUT /tenant/{id}`、`DELETE /tenant/{id}`、`POST /tenant/rebind-user`），入参 / 返回引用 schemas；经统一 axios 实例（`apis/base.ts`），后端裸返回。
- **services/tenant.ts**：业务编排层，透传 apis；错误 `throw new Error` 上抛；**不持有状态**。
- **pages/tenant/index.tsx**：租户管理页，Semi `Table` 列表 + `Form` 新增/编辑共用弹窗 + `Modal.confirm` 删除二次确认 + `FEmpty` 空态；数据经 `tenantService`（pages 不直接依赖 apis）。
- **pages/user/index.tsx**（消费方）：用户管理页经 `tenantService.rebindUser` 提供「调整租户」入口（仅 `super_admin` 可见）。

## 对外导出（契约标识符）

### schemas

- `TenantStatus`（type：`string`）—— openapi `Tenant.status`，后端未约束枚举值集合
- `TenantApiDTO`（interface：`id` / `name` / `status` / `created_at` / `updated_at`）—— 根实体，**无 `tenant_id` 字段**
- `CreateTenantRequest`（interface：`name` / `status` 必填）
- `UpdateTenantRequest`（interface：`name?` / `status?` 可空）
- `RebindUserRequest`（interface：`user_id` / `tenant_id` 必填，均 `string`）—— 变更用户租户绑定请求；**仅修改 `tenant_id`，不涉及角色等其它字段**

### apis

- `tenantApi.create(data: CreateTenantRequest)` → `TenantApiDTO`（`x-auth: super_admin`）
- `tenantApi.list(params?: TenantListParams)` → `PaginatedResult<TenantApiDTO>`（`items` 非数组时降级为空数组）
- `tenantApi.getById(id: string)` → `TenantApiDTO`
- `tenantApi.update(id: string, data: UpdateTenantRequest)` → `TenantApiDTO`（`x-auth: super_admin`）
- `tenantApi.remove(id: string)` → `TenantApiDTO`（返回被删对象；`x-auth: super_admin`）
- `tenantApi.rebindUser(data: RebindUserRequest)` → `UserApiDTO`（`POST /tenant/rebind-user`；`x-auth: super_admin`）

### services

- `tenantService.create / list / getById / update / remove / rebindUser`（透传 `tenantApi`；**不**持有状态）

### pages

- `TenantPage`（`React.FC`）：列表 + 新增/编辑 + 删除；数据经 `tenantService`。
- `UserPage`（消费方）：操作列「调整租户」入口（仅 `super_admin` 可见），弹窗经 `tenantService.list` 拉取租户候选 + `tenantService.rebindUser` 提交。

## 关键行为约定

### 权限

- **MUST** `/tenant/*` 仅 `super_admin` 可见可操作：路由经 `RequireRole roles=['super_admin']` 拦截、菜单项带 `roles` 过滤。
- **MUST** 前端不解析 JWT，角色只从 `stores/auth.user.role` 读取。
- **MUST** 非授权角色即使绕过入口直达 URL，也被 `RequireRole` 重定向；后端接口仍 403 兜底。

### 数据边界

- **MUST** 所有 ID 按 `string` 处理（雪花 ID，禁止转 Number）。
- **MUST** `created_at` / `updated_at` 为 int64 epoch（秒），页面负责格式化为可读时间，服务层保持裸数字。
- **MUST** `apis/tenant.ts` 的 `list` 沿用 `PaginatedResult` 守卫（`items` 非数组降级为空数组）。

### 页面交互

- **MUST NOT** 假成功：创建 / 更新 / 删除失败时页面展示后端错误（`Toast.error`），弹窗不关闭、输入保留。
- **MUST** 删除需 `Modal.confirm` 二次确认，文案明示「删除后其下归属将受影响，且不可恢复」。
- **MUST** 状态列经 `f-status-tag` 渲染（默认状态映射：`active`→生效中、`inactive`→已停用、`suspended`→已冻结，未知回退原文）。
- **MUST** 新增 / 编辑共用一套 Modal+Form；`name` 必填、`status` 下拉必选。

### 变更用户租户绑定（rebind）

- **MUST** `POST /tenant/rebind-user` 仅 `super_admin` 可调用（`x-auth: super_admin`），非超级管理员页面不展示入口。
- **MUST** 入参仅 `user_id` + `tenant_id`；该操作**只改 `tenant_id`**，不涉及角色等其它字段（角色仍走 `PUT /user/{id}`）。
- **MUST** 用户管理页「调整租户」弹窗的目标租户候选经 `tenantService.list({ page: 1, per_page: 100 })` 首页大页拉取；提交成功后关闭弹窗并刷新用户列表。
- **MUST NOT** 假成功：弹窗打开拉取租户候选失败或提交失败时 `Toast.error`，提交失败弹窗不关闭、已选目标租户保留。

### 分层

- **MUST** 依赖方向：`schemas/tenant.ts`（叶子）← `apis/tenant.ts` ← `services/tenant.ts` ← `pages/tenant/`。
- **MUST NOT** pages 直接依赖 apis。
- **MUST NOT** schemas import 任何上层。

## 边界条件

- **列表为空 / 后端返回脏分页**：`items` 非数组时降级空数组，不崩溃；空列表展示 `FEmpty`。
- **删除后当前页删空**：删除成功后刷新当前页（`loadList()`）。
- **类型收窄**：禁止 `as any` / `as unknown as` / `@ts-ignore`。
- **状态未知值**：`status` 为后端未覆盖的新值时回退展示原文，不报错。

## 未覆盖（留待后续）

- **用户组 / 日志管理**：属独立管理域，另立工作项（ADR-010 范围边界）。
- **租户级联数据管理**（其下用户 / 配置）：本页仅租户自身 CRUD。
