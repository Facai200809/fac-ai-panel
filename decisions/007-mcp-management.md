# 007-mcp-management

- 状态：Accepted
- 日期：2026-08-22

## 背景与问题

MAS 后端 openapi（`docs/external/openapi.yaml`）提供了完整的 MCP server 管理契约，前端当前 `pages/mcp/index.tsx` 仅为占位 UI（表头 + 空内容，无数据接入、无「新增」逻辑）。需将 MCP 管理真正接入数据层与页面。

现状痛点与约束：

1. **无 MCP 数据层**：前端无 `schemas/mcp.ts`、无 `apis/mcp.ts`，`/mcp/*` 接口完全未消费。
2. **占位页面**：`pages/mcp/index.tsx` 只有标题 / 新增按钮 / 租户筛选 / 视图切换的外壳，内容区为空，交互（新增表单、列表渲染、删除、状态展示）均未实现。
3. **契约一致性问题**：本次接入须沿用既有数据层约定（ADR-003）——snake_case 直连、无 `ApiResponse` 解包、`PaginatedResult<T>` 分页、`base URL = /api + Vite proxy`、JWT（ADR-004）。
4. **敏感信息**：MCP 注册含 `auth_secret` 密文，`McpApiDTO` 明确**不含** `auth_secret`——前端必须理解「创建时提交密钥、回显绝无密钥」，UI 与数据层需遵守该边界。
5. **创建即测试**：`POST /mcp/create` 语义是「连接测试 + 加密落库」，失败（连接不通）则注册失败返回错误，前端应反馈失败原因。
6. **与 Agent 的绑定关系**：openapi 通过 `/agent/{id}/mcp/{server_id}` 在 agent 侧绑定/解绑 MCP（仅本租户、强拒 global），与「MCP server 本身管理」是两个层面，需明确本 ADR 的范围边界。

待决策：MCP server 自身管理（注册 / 分页列表 / 详情 / 删除）如何接入前端数据层与页面？范围是否含 agent-mcp 绑定/解绑交互？

## 决策

### 1. 范围界定：本期聚焦 MCP server 自身管理

本期 ADR 只覆盖 MCP server 自身生命周期：**注册（create）、分页列表（list）、单条详情（get）、删除（delete）**。

- agent-mcp 绑定/解绑（`/agent/{id}/mcp/{server_id}`）属 **agent 管理域**，其交互应在 Agent 管理页面落地，本 ADR 只约定数据层预留，不做绑定 UI。新增 ADR（agent 管理）时承接。
- 原因：MCP 与 Agent 是 openapi 中两个独立管理域，混在一个 ADR 会导致范围膨胀、评审面扩大；MCP server 管理是本行政主线的独立可交付。

> 若后续确认「本期就要在本页做 agent 绑定」，再修订本 ADR 扩展范围（见修订记录）。

### 2. 数据层：新增 `schemas/mcp.ts` + `apis/mcp.ts`，沿用 ADR-003 约定

- `schemas/mcp.ts`（纯叶子，无副作用）：
  - `McpApiDTO`：对齐 openapi——`id`、`name`、`description`、`endpoint`、`transport`、`auth_type`、`enabled`、`status`、`created_at`、`updated_at`，以及可空 `last_error`、`last_synced_at`。**不含 `auth_secret`**。
  - `CreateMcpRequest`：`name`、`endpoint` 必填；`description`、`auth_type`、`auth_secret` 可空。
  - 派生可枚举：`transport`（stdio/http/…）、`auth_type`（bearer/api_key/…）、`status`（active/error/…）、`ScopeKind`（本租户/global，配合 agent 绑定域）。以 openapi 枚举为准，缺省用 `string` 起步、不前置过度建模。
- `apis/mcp.ts`：
  - `create(data: CreateMcpRequest)` → `POST /mcp/create`
  - `list({ page, per_page })` → `PaginatedResult<McpApiDTO>`（默认取首页）
  - `getById(id)` → `GET /mcp/{id}`
  - `remove(id)` → `DELETE /mcp/{id}`（删除返回 `McpApiDTO`，即被删对象）
  - 全部走 `apis/base.ts` 的 HTTP 错误规范化（`4xx/5xx → Error`），不新增解包。
- 字段命名 `snake_case` 直连后端，不做映射。

### 3. 页面：完善 `pages/mcp/index.tsx`

- **列表**：挂载时 `list({ page:1 })` 拉首页，Semi `Table` 渲染（name / endpoint / transport / auth_type / status / created_at），空态用 `FEmpty`。
- **新增**：头部「新增」按钮弹出 `Modal` 表单（name / endpoint / description / auth_type / auth_secret），提交调 `create()`；调用后刷新列表。
- **删除**：行操作「删除」经二次确认后 `remove(id)`，删除后刷新本地列表。
- **状态/错误**：`status` 字段按枚举渲染标签（如 error 显示红点 + `last_error` 提示）；创建失败（连接测试未过）展示后端返回的错误信息。
- **租户筛选**：本期保留 `Select` 外壳，`/mcp/list` 未提供免认证按租户过滤出参（分页仅 page/per_page），筛选联动数据留待租户上下文就绪后接入（见负面后果）。
- 视图切换（网格/列表）保留现有 UI 外壳，本期列表态为主，网格态可后置完善。

### 备选方案对比

| 方案 | 优点 | 缺点 | 是否采纳 |
|------|------|------|----------|
| **A. 本期聚焦 MCP server 自身管理（create/list/get/delete），agent 绑定另建 ADR** | 范围清晰、评审面小、可独立交付 | agent 绑定交互需另立工作项 | ✅ |
| B. 本期一并做 agent-mcp 绑定/解绑 UI | 一页搞定运维闭环 | 范围膨胀、耦合 agent 管理域、评审复杂度高 | ❌ |
| C. 复用泛用数据层模板，不单独建 schemas/mcp.ts | 少文件 | 破坏 schemas 分域清晰度与 openapi 镜像一一对应 | ❌ |
| D. 数据层做 snake↔camel 映射 | 前端风格统一 | 违背 ADR-003「直连后端 snake_case」，映射泄漏字段、增维护成本 | ❌ |

## 理由

1. **范围收敛利于本行政主线交付**：MCP server 管理是独立、可评审、可验收的一块；agent 绑定依赖「agent 管理域」与可见性/global 判定语义，二者拆开才好各自把关。绑定数据层可先以 `put/delete /agent/{id}/mcp/{server_id}` 在 apis/mcp.ts 预留方法，但 UI 归 agent ADR。
2. **沿用 ADR-003 数据层约定零改造成本**：本项与既有会话/消息一致走 snake_case 直连 + `PaginatedResult` + `/api` proxy，前端已有一套成熟拦截与分页范式，直接复用。
3. **`McpApiDTO` 不含 `auth_secret` 是后端安全契约**：创建时提交密钥、回显永不带密钥。前端据此做「编辑不回显密钥」「删除可重建」的交互预期，避免误以为能读到密钥。
4. **创建即连接测试**：`POST /mcp/create` 失败即注册失败，前端把 `4xx` 错误（含连接失败）直接展示，不做前端侧假成功，保证「列表里的一定是已连通/可用的 server」这一后端语义。
5. **按接口最小实现，只取首页分页**：与 ADR-003 分页决策一致，首屏 `page=1` 满足主流程，「加载更多」按需后置，避免过度设计。

## 正面后果

- MCP 管理获得真实数据闭环：注册（连接测试）→ 列表 → 详情 → 删除，均可直接操作后端。
- 数据层与 openapi `McpApiDTO` / `CreateMcpRequest` 一一镜像，后续后端字段变更只需改 schema。
- 为 agent-mcp 绑定、skill 管理、模型选择等后续管理页提供可复制的「schemas + apis + page + 分页/表单」模式。
- 密文边界在数据层明示（DTO 无 `auth_secret`），降低前端误泄露密钥风险。

## 负面后果与缓解

- **agent 绑定交互本期不含**：→ 缓解：在新增 ADR（agent 管理）中承接绑定/解绑 UI；本 ADR 取舍 record 标注边界，避免范围蔓延。
- **租户筛选 Select 本期不联动数据**：→ 缓解：`/mcp/list` 无按租户过滤出参，且当前登录态未必有租户上下文；保留外壳，待租户上下文 / 对应出参就绪后接入。
- **列表态为主、网格态后置**：→ 缓解：保留现有视图切换外壳，本期以 Semi `Table` 列表为主，网格只是展示形态差异，不影响数据层。
- **创建失败挫败感**：→ 缓解：明确展示后端连接测试错误信息 + `last_error`，提示先校验 endpoint / 认证；失败输入不回退（会话内状态保留）。

## 修订记录

| 日期 | 变更摘要 |
|------|----------|
| 2026-08-22 | 初次建档（Proposed）：MCP server 自身管理接入前端——scope 聚焦 create/list/get/delete，agent 绑定另建 ADR；数据层 schemas/mcp.ts + apis/mcp.ts 沿用 ADR-003；页面完善 pages/mcp/index.tsx；security 沿用 JWT |