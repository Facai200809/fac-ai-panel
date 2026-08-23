# MCP 管理行为契约

> 本契约描述 MCP server 管理领域（`schemas/mcp.ts`、`apis/mcp.ts`、`services/mcp.ts`、`pages/mcp/`）对外暴露的确定性行为。
> 决策依据见 [decisions/007-mcp-management.md](../decisions/007-mcp-management.md)。
> 接口对齐真实后端 openapi（`docs/external/openapi.yaml`）：注册 `POST /mcp/create`、分页 `GET /mcp/list`、查单条 `GET /mcp/{id}`、删除 `DELETE /mcp/{id}`、启停 `PUT /mcp/{id}/enable` / `PUT /mcp/{id}/disable`、重新握手 `GET /mcp/{id}/inspect`。

## 模块职责

- **schemas/mcp.ts**：MCP 领域纯类型（`McpApiDTO` / `CreateMcpRequest` + `McpTransport` / `McpAuthType` / `McpStatus` 字符串别名），无逻辑无副作用；字段命名遵循后端 `snake_case` 约定。
- **apis/mcp.ts**：MCP 接口路径声明（`POST /mcp/create`、`GET /mcp/list`、`GET /mcp/{id}`、`DELETE /mcp/{id}`、`PUT /mcp/{id}/enable`、`PUT /mcp/{id}/disable`、`GET /mcp/{id}/inspect`），入参 / 返回引用 schemas；经统一 axios 实例（`apis/base.ts`），后端裸返回。
- **services/mcp.ts**：业务编排层，透传 apis；错误 `throw new Error` 上抛；**不持有状态**。
- **pages/mcp/index.tsx**：MCP 管理页，Semi `Table` 列表 / `grid` 网格卡片 + `Form` 新增弹窗 + `Modal.confirm` 删除二次确认 + `Switch` 启停 + 重新握手按钮；数据经 `mcpService`（pages 不直接依赖 apis）。

## 对外导出（契约标识符）

### schemas

- `McpTransport`（type：`string`）—— openapi `McpApiDTO.transport`，后端未约束枚举值集合
- `McpAuthType`（type：`string`）—— openapi `McpApiDTO.auth_type`（可空）
- `McpStatus`（type：`string`）—— openapi `McpApiDTO.status`（可空）
- `McpApiDTO`（interface：`id` / `name` / `description` / `endpoint` / `transport` / `auth_type` / `enabled` / `status` / `last_error` / `last_synced_at` / `created_at` / `updated_at`）—— **不含 `auth_secret`**
- `CreateMcpRequest`（interface：`name` / `endpoint` 必填，`description?` / `auth_type?` / `auth_secret?` 可空）

### apis

- `mcpApi.create(data: CreateMcpRequest)` → `McpApiDTO`（注册即连接测试 + 加密落库；失败上抛，不假成功）
- `mcpApi.list(params?: McpListParams)` → `PaginatedResult<McpApiDTO>`（`items` 非数组时降级为空数组）
- `mcpApi.getById(id: string)` → `McpApiDTO`
- `mcpApi.remove(id: string)` → `McpApiDTO`（返回被删对象）
- `mcpApi.enable(id: string)` → `McpApiDTO`（返回启停后的最新 DTO）
- `mcpApi.disable(id: string)` → `McpApiDTO`（返回启停后的最新 DTO）
- `mcpApi.inspect(id: string)` → `McpApiDTO`（重新握手后刷新 `status`/`last_error` 等状态）

### services

- `mcpService.create / list / getById / remove / enable / disable / inspect`（透传 `mcpApi`；**不**持有状态）

### pages

- `McpPage`（`React.FC`）：列表 / 网格 + 新增 + 删除 + 启停（`Switch`）+ 重新握手；数据经 `mcpService`。

## 关键行为约定

### 密钥边界

- **MUST** `McpApiDTO` 不含 `auth_secret` 密文字段——创建时提交密钥，回显永不带密钥（后端安全契约）。
- **MUST** 新增表单 `auth_secret` 输入用 `mode="password"`，并标注「仅提交时使用，服务端加密存储，不会回读」。

### 注册与错误

- **MUST** `create` 即「连接测试 + 加密落库」，失败由 axios 拦截器规范化为 `Error` 上抛。
- **MUST NOT** 假成功：创建失败时页面展示后端错误（`Toast.error`），弹窗不关闭、输入保留。

### 列表与分页

- **MUST** `apis/mcp.ts` 的 `list` 沿用 `PaginatedResult` 守卫（`items` 非数组降级为空数组），对齐 `message.ts` 模式。
- **MUST** 页码从 1 开始（与项目既有 `conversation/list` / `message/list` 约定一致）。

### 分层

- **MUST** 依赖方向：`schemas/mcp.ts`（叶子）← `apis/mcp.ts` ← `services/mcp.ts` ← `pages/mcp/`。
- **MUST NOT** pages 直接依赖 apis（legal 依赖方向仅 `pages → components/services/stores/schemas`）。
- **MUST NOT** schemas import 任何上层（含 Semi-UI）。

### 页面交互

- **MUST** 仪表操作按钮走 Semi 组件；状态列用 `Tag` + 颜色，已知状态映射文案、未知回退原文。
- **MUST** 删除需 `Modal.confirm` 二次确认。
- **MUST** 启停用 `Switch`：`checked` 绑定 `McpApiDTO.enabled`，切换触发 `enable`/`disable`，成功或失败后 `loadList()` 刷新以对齐服务端权威状态。
- **MUST** 重新握手用按钮触发 `inspect`，成功刷新列表，失败 `Toast.error` 不刷新。

## 边界条件

- **列表为空 / 后端返回脏分页**：`items` 非数组时降级空数组，不崩溃。
- **删除后当前页删空**：删除成功后刷新当前页（`loadList()`），不追求回退上一页（首版简化）。
- **类型收窄**：禁止 `as any` / `as unknown as` / `@ts-ignore`。
- **状态未知值**：`status` 为后端未覆盖的新值时回退展示原文，不报错。

## 未覆盖（留待后续）

- **agent-mcp 绑定 / 解绑**（`/agent/{id}/mcp/{server_id}`）：划归 agent 管理域，另建 ADR。
- **租户筛选**：页面保留筛选外壳，本期不联动数据（`/mcp/list` 无按租户过滤出参，登录态暂缺租户上下文）。
- **加载更多 / 无限滚动**：仅首屏首页 + 手动翻页。