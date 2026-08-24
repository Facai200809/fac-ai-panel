# 010-tenant-user-management

- 状态：Accepted
- 日期：2026-08-23

## 背景与问题

MAS 后端 openapi（`docs/external/openapi.yaml`）提供了租户（`/tenant/*`）与用户（`/user/*`）两个管理域的完整 CRUD 契约，且带明确的角色门槛（`/tenant` 仅 `super_admin`，`/user` 需 admin）。当前前端**尚无**这两个管理页：无对应 schemas / apis / services、无路由与导航入口，管理能力完全空缺。

现状痛点与约束：

1. **无任何数据层与页面**：`schemas/`、`apis/`、`services/`、`pages/` 均无 tenant / user 相关文件，接口完全未消费。
2. **契约一致性问题**：须沿用既有数据层约定（ADR-003）——snake_case 直连、无 `ApiResponse` 解包、`PaginatedResult<T>` 分页、`base URL = /api + Vite proxy`、JWT（ADR-004）。
3. **权限边界存在强约束**（见 `docs/external/permission-alignment-guide.md`）：
   - `/tenant/*` 鉴权为 `x-auth: super_admin`，**仅超级管理员**可见可操作（跨租户平台管理）。
   - `/user/*` 鉴权为 `x-auth: admin`（`super_admin` + `tenant_admin`），租户管理员可管理本租户内用户。
   - 前端须按 `user.role` 控制入口显隐，401 统一跳登录、403/404 统一兜底。
4. **角色为静态三角色**：`super_admin` / `tenant_admin` / `user`（openapi `UserRole` 枚举），无 RBAC 权限表。
5. **ID 一律字符串**：租户、用户雪花 ID 均须当 `string` 处理（ADR-003 / 权限指南第六节）。
6. **与既有管理页的关系**：skill / mcp / agent 管理（ADR-007/008/009）已提供「schemas + apis + services + page」的可复制范式，本项直接复用同一套分页 / 表单 / 删除确认模式。

待决策：租户管理与用户管理两个页面如何接入前端数据层与页面？范围是否含用户组（group）管理与日志？权限边界（super_admin / admin）如何在页面与入口落地？

## 决策

### 1. 范围界定：本期只做「租户管理」+「用户管理」，启用管理权限维度

本期覆盖两组 CRUD：

- **租户管理（仅 `super_admin`）**：创建（create）、分页列表（list）、单条（get）、更新（update）、删除（delete）—— `pages/tenant`。
- **用户管理（`super_admin` + `tenant_admin`）**：创建（create）、分页列表（list）、单条（get）、更新（update）、删除（delete）—— `pages/user`。

明确排除在本期之外（后续另立工作项）：

- **用户组管理 `/group/*`**：本期不做，`/user/list` 虽提供 `group_id` 过滤入参，但该过滤下拉依赖 group 列表数据源，待用户组管理落地后再接入；本期用户列表不做按组筛选。
- **访问日志 `/access-log` / 智能体日志 `/agent-log`**：属日志域，本期不做。
- **用户与业务的归属关系**（skill / mcp / agent 是否个人/本租户）：由后端代理（权限指南），前端不推断。

### 2. 权限边界：按 `user.role` 控制入口显隐，接口 403 统一兜底

- **导航 / 菜单入口**（与权限指南三-A 对齐）：
  - 租户管理：**仅 `super_admin`** 显示。
  - 用户管理：`super_admin` / `tenant_admin` 显示。
- role 只从 `/auth/current`（或登录响应）的 `user.role` 读取，**前端不解析 JWT**。
- 业务操作不因前端隐藏而跳过：接口 401 → 清登录态跳登录；403 / 404 → 按「无权 / 不存在」提示兜底。
- 路由守卫沿用 ADR-004 的认证守卫；管理入口的显隐在导航配置层按 role 判定，不让非授权角色进入对应路由。

### 3. 数据层与表单模型

- **schemas**：独立 `schemas/tenant.ts` + `schemas/user.ts`（与 ADR-009 独立 schema 文件避冲突的做法一致，不并入单一文件）：
  - `schemas/tenant.ts`：`TenantApiDTO`（`id`、`name`、`status`、`created_at`、`updated_at`）、`CreateTenantRequest`（`name`、`status` 必填）、`UpdateTenantRequest`（`name`/`status` 可空）。
  - `schemas/user.ts`：`UserApiDTO`（`id`、`tenant_id`、`username`、`display_name`、`email`、`phone`、`role`、`status`、`created_at`、`updated_at`、可空 `group_id`）、`CreateUserRequest`（`username`/`password`/`role`/`status` 必填，`display_name`/`email`/`phone`/`group_id` 可空）、`UpdateUserRequest`（全字段可空，可改密码 `password`）。
- **枚举**：`Role`（`super_admin`/`tenant_admin`/`user`，对齐 openapi `UserRole`），中文展示映射：超级管理员 / 租户管理员 / 普通用户；`status` 为未约束 `string`，覆盖已知值（如 active/inactive）后回退原文。
- **apis**：`apis/tenant.ts` + `apis/user.ts`，全部走 `apis/base.ts` 的 HTTP 错误规范化（`4xx/5xx → Error`）：
  - `tenant`: `create` → `POST /tenant/create`；`list({page, per_page, status?})` → `PaginatedResult<TenantApiDTO>`；`getById` → `GET /tenant/{id}`；`update` → `PUT /tenant/{id}`；`remove` → `DELETE /tenant/{id}`。
  - `user`: `create` → `POST /user/create`；`list({page, per_page, status?})` → `PaginatedResult<UserApiDTO>`（保留 `group_id` 出参类型，本期不发）；`getById` → `GET /user/{id}`；`update` → `PUT /user/{id}`；`remove` → `DELETE /user/{id}`。
- **services**：`services/tenant.ts` + `services/user.ts`，封装 apis 供页面调用（pages 不直接依赖 apis，循架构红线）。
- 字段命名 `snake_case` 直连后端，不做 camel 映射；`created_at`/`updated_at` 为 int64 时间戳，页面转可读格式。

### 4. 页面：参考 mcp 管理页（ADR-007 §3）的壳与交互

两个页面复用同一套页面骨架（`container` + `header` 操作栏 + `content` 列表容器 + `Modal` 表单 + 二次删除确认 + 分页）：

- **租户管理 `pages/tenant`**：头部标题「租户管理」+「新增」按钮；`Table` 渲染 `name` / `status`（Tag）/ `created_at`；行操作「编辑」（Modal 表单复用）/「删除」（二次确认）；新增表单字段 `name`（必填）+ `status`（必填）。
- **用户管理 `pages/user`**：头部标题「用户管理」+「新增」按钮；`Table` 渲染 `username` / `display_name` / `role`（Tag 中文）/ `status`（Tag）/ `created_at`；行操作「编辑」（含改角色、改密码、启停态）/「删除」（二次确认）；新增表单字段 `username` / `password` / `role` / `status` 必填，`display_name` / `email` / `phone` 可空。
- 本期**保持列表为主**的单视图，不引入网格视图外壳（租户 / 用户字段以表格展示最直观，撤去 mcp 页的 grid/list 切换以聚焦管理操作，避免过度设计）。
- 创建/更新/删除成功均刷新列表，失败展示后端错误信息且表单输入不回退（弹窗不关）。
- 权限兜底：非授权角色即便绕过入口调用，也会在接口报 403 时提醒「无权操作」。

### 备选方案对比

| 方案 | 优点 | 缺点 | 是否采纳 |
|------|------|------|----------|
| **A. 本期做租户 + 用户两个 CRUD 页，聚焦 super_admin/admin 权限维度；排除 group 管理与日志** | 范围清晰、两页同源共享架构、权限维度明确、可独立验收 | 用户组下拉、日志留待后续 | ✅ |
| B. 一并实现用户组 `/group/*` 管理 | 用户列表可按组过滤闭环 | 范围膨胀、引入第三个管理域、推迟本行政主线交付 | ❌ |
| C. 一并实现访问 / 智能体日志页 | 运维可见性一步到位 | 日志字段形态（method/path/status）与 CRUD 管理页不同构，且非用户当前诉求 | ❌ |
| D. 复用 MCP 的单页网格/列表切换壳 | 视觉一致 | 租户 / 用户是纯 CRUD 表，切换是无效交互，徒增复杂度 | ❌ |
| E. 单个 schemas 文件合并 tenant+user | 少文件 | 破坏 schemas 分域清晰且与 openapi 域一一对应原则；与 ADR-009 独立文件决策冲突 | ❌ |

## 理由

1. **权限边界是后端硬约束，前端必须显式对齐**：`/tenant` 仅 `super_admin`、`/user` 需 admin 是 openapi `x-auth` 明确标注，也是权限对齐指南的三-A 能力表。前端按 role 控制入口、403 统一兜底，既是功能要求也是安全边界，不能只靠后端拦截而前端乱放入口。
2. **租户与用户是管理域的两张相邻 CRUD 表，共用角色/状态枚举与 admin 导航语义**，合并为一个决策单元评审更聚焦；但各自独立 schema/apis/services 文件，保持与 openapi 域一一对应（与 ADR-007/008/009 范式一致）。
3. **沿用 ADR-003 数据层约定零改造成本**：snake_case 直连 + `PaginatedResult` + `/api` proxy + JWT 已有成熟范式，直接复用。
4. **避免范围膨胀**：用户组 / 日志是独立管理域，本期捆入会拖慢「租户 + 用户」这一明确主线的交付与验收；`group_id` 过滤数据源未就绪，强行做是无源之水。
5. **列表为主单视图更贴合 CRUD 管理**：租户 / 用户表字段（状态、角色、时间戳）用 `Table` 最佳，mcp 页的网格切换在纯管理表上无增益，撤去以聚焦操作。
6. **表单可复用化**：编辑与新增共用一套 Modal 表单（编辑时预填、密码留空表示不改），降低两页重复代码，与 mcp 新增表单同构。

## 正面后果

- 租户、用户两页获得真实数据闭环：创建 → 列表 → 详情 → 更新 → 删除，可直接操作后端。
- 权限维度（super_admin / admin）在前端入口层显式对齐后端，403 兜底统一，减少越权入口暴露。
- 数据层与 openapi `Tenant` / `User` / `CreateTenantRequest` / `CreateUserRequest` 等镜像，后续字段变更只需改 schema。
- 为后续用户组 / 日志页提供可复制的「权限校验 + schemas + apis + services + table CRUD」范式。

## 负面后果与缓解

- **用户组下拉本期不含**：→ 缓解：`/user/list` 的 `group_id` 入参在 api 层预留类型，待用户组管理页落地后接入筛选数据源。
- **日志页待办**：→ 缓解：访问日志 / 智能体日志另立工作项；本 ADR 声明边界，避免范围蔓延。
- **仅 super_admin 可见租户管理，普通用户/租户管理员看不到该入口**：→ 缓解：这正是后端语义，前端按 role 显隐入口，「看不到」即「无权限」；若用户被降权，重新拉取 `/auth/current` 刷新入口。
- **删除为真实删除**：→ 缓解：二次确认弹窗明示对象名，提示不可恢复；租户删除会连带其下归属，属后端事务语义。

## 修订记录

| 日期 | 变更摘要 |
|------|----------|
| 2026-08-23 | 初次建档（Accepted）：租户管理（仅 super_admin）+ 用户管理（admin）两页 CRUD 接入；排除用户组 / 日志；按 role 控制入口 + 403 兜底；独立 schemas/tenant、schemas/user + apis/services；页面参考 mcp 管理页壳、采用列表为主单视图 |
| 2026-08-24 | 增补：变更用户租户绑定（`POST /tenant/rebind-user`，`x-auth: super_admin`）——`schemas/tenant.ts` 新增 `RebindUserRequest`（`user_id`/`tenant_id`，仅改 `tenant_id`）；`apis/services/tenant` 新增 `rebindUser`；用户管理页操作列新增「调整租户」入口（仅 super_admin 可见）+ 弹窗（`tenantService.list` 拉取租户候选大页 + Select + 确认提交，成功刷新列表） |