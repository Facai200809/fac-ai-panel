# Agent 管理行为契约

> 本契约描述 agent 管理领域（`schemas/agent-management.ts`、`apis/agent.ts`、`services/agent.ts`、`pages/agent/`）对外暴露的确定性行为。
> 决策依据见 [decisions/009-agent-management.md](../decisions/009-agent-management.md)。
> 接口对齐真实后端 openapi（`docs/external/openapi.yaml`）：创建 `POST /agent/create`、分页 `GET /agent/list`（items 带绑定 brief 集）、查单条 `GET /agent/{id}`（返回 AgentDetail 含完整绑定集）、编辑 `PUT /agent/{id}`、删除 `DELETE /agent/{id}`；绑定/解绑动作按 HEAD 版 openapi 路径 `PUT|DELETE /agent/{id}/mcp|skill/{id}`（最新 openapi 已删除动作端点，仅保留查询）。

## 模块职责

- **schemas/agent-management.ts**：agent 管理领域纯类型（`AgentApiDTO` / `AgentListDTO` / `AgentDetail` / `AgentMcpBrief` / `AgentSkillBrief` / `CreateAgentRequest` / `UpdateAgentRequest`），无逻辑无副作用；字段命名遵循后端 `snake_case` 约定。文件独立为 `agent-management.ts`——`schemas/agent.ts` 已被 AG-UI 传输表面契约占用（映射 `spec/f-ai-chat.md`）。
- **apis/agent.ts**：agent 接口路径声明（`POST /agent/create`、`GET /agent/list`、`GET /agent/{id}`、`PUT /agent/{id}`、`DELETE /agent/{id}` + 绑定/解绑 `PUT|DELETE /agent/{id}/mcp|skill/{id}`），入参 / 返回引用 schemas；经统一 axios 实例（`apis/base.ts`），后端裸返回。
- **services/agent.ts**：业务编排层，透传 apis；错误 `throw new Error` 上抛；**不持有状态**。
- **pages/agent/index.tsx**：Agent 管理页，Semi 网格卡片 / `Table` 列表双视图 + 新增/编辑 `Modal`+`Form` + `Descriptions` 详情弹窗 + `Modal.confirm` 删除二次确认 + 编辑态 `Switch` 启停 + 详情弹窗内 mcp/skill 装配绑定/解绑；数据经 `agentService` / `mcpService` / `skillService`（pages 不直接依赖 apis）。

## 对外导出（契约标识符）

### schemas

- `AgentApiDTO`（interface：`id` / `tenant_id` / `owner_user_id` / `name` / `description` / `system_prompt` / `model_id` / `max_turns` / `max_cost_usd` / `enabled`；`model_id` 为绑定的模型雪花 ID 十进制字符串，ADR-033 决策 5）
- `AgentMcpBrief`（interface：`id` / `name` / `description` / `endpoint` / `enabled`；列表入口的 MCP 轻量展示项）
- `AgentSkillBrief`（interface：`id` / `name` / `description` / `enabled`；列表入口的 skill 轻量展示项）
- `AgentListDTO`（interface `extends AgentApiDTO`：`mcps?` / `skills?`；列表项带绑定 brief 集）
- `AgentDetail`（interface `extends AgentApiDTO`：`mcps` / `skills`；详情响应含完整绑定集）
- `CreateAgentRequest`（interface：`name` / `description` / `system_prompt` 必填，`model_id?` 可空（未选走后端 is_default 兜底，ADR-033 决策 5）、`max_turns?` / `max_cost_usd?` 可选）
- `UpdateAgentRequest`（interface：`description?` / `enabled?` / `max_cost_usd?` / `max_turns?` / `model_id?` / `name?` / `system_prompt?` 全部可空）
- `AgentSelectOption`（interface：`value`（agent_id 十进制字符串）/ `label`（agent 名）/ `description?`；chat 输入框配置区 agent 下拉选项，由 `agentService.listOptions()` 从 `/agent/list` 已启用项转换而来）

### apis

- `agentApi.list(params?: AgentListParams)` → `PaginatedResult<AgentListDTO>`（`items` 非数组时降级为空数组）
- `agentApi.getById(id: string)` → `AgentDetail`
- `agentApi.create(payload: CreateAgentRequest)` → `AgentApiDTO`
- `agentApi.update(id: string, payload: UpdateAgentRequest)` → `AgentApiDTO`
- `agentApi.remove(id: string)` → `AgentApiDTO`（返回被删对象）
- `agentApi.bindMcp(id, serverId)` / `unbindMcp(id, serverId)` → `AgentApiDTO`（`PUT|DELETE /agent/{id}/mcp/{server_id}`）
- `agentApi.bindSkill(id, skillId)` / `unbindSkill(id, skillId)` → `AgentApiDTO`（`PUT|DELETE /agent/{id}/skill/{skill_id}`）

### services

- `agentService.list / getById / create / update / remove`（透传 `agentApi`；**不**持有状态）
- `agentService.bindMcp / unbindMcp / bindSkill / unbindSkill`（透传 `agentApi`）

### pages

- `AgentPage`（`React.FC`）：网格 / 列表双视图 + 新增 / 编辑 + 详情 + 删除 + 启停（编辑态 Switch）+ 详情弹窗内 mcp/skill 装配绑定/解绑；数据经 `agentService` / `mcpService` / `skillService`。

## 关键行为约定

### 范围边界

- **MUST** 提供完整 CRUD（list / getById / create / update / remove）：openapi 对 agent 有 create / update 端点，前端据实做新增 / 编辑 / 启停。
- **MUST** 提供 mcp/skill 装配绑定 / 解绑（bindMcp / unbindMcp / bindSkill / unbindSkill）：绑定集经 `AgentDetail`（`GET /agent/{id}` 返回 mcps/skills）枚举，动作按 HEAD 版 openapi 路径 `PUT|DELETE /agent/{id}/mcp|skill/{id}` 调用。
- **MUST NOT** 提供独立 enable / disable 端点：agent 无 `/enable|disable`，启停经 `UpdateAgentRequest.enabled` 提交。

### 类型约定

- **MUST** `AgentApiDTO.id` 用 `string`（openapi 虽声明 int64，但项目既有约定统一为雪花 ID 十进制字符串，见决策 009 理由#4）。
- **MUST** `tenant_id` / `owner_user_id` 用 `string`（openapi string，雪花 ID 十进制字符串）；`max_turns` / `max_cost_usd` 保持 `number`（openapi int32 / double）。
- **MUST NOT** `AgentApiDTO` 含 `created_at` / `updated_at`：openapi `AgentMeta` 不含时间戳字段（区别于 skill / mcp 契约）。

### 列表与分页

- **MUST** `apis/agent.ts` 的 `list` 沿用 `PaginatedResult` 守卫（`items` 非数组降级为空数组），对齐 `skill.ts` / `mcp.ts` 模式。
- **MUST** 页码从 1 开始（与项目既有约定一致）。

### 分层

- **MUST** 依赖方向：`schemas/agent-management.ts`（叶子）← `apis/agent.ts` ← `services/agent.ts` ← `pages/agent/`。
- **MUST NOT** pages 直接依赖 apis（legal 依赖方向仅 `pages → components/services/stores/schemas`）。
- **MUST NOT** schemas import 任何上层（含 Semi-UI）。

### 页面交互

- **MUST** 新增 / 编辑共用 `Modal + Form`：`name` / `model_id` / `description` / `system_prompt` 必填，`max_turns` / `max_cost_usd` 数字输入（0 = 无限制）；`model_id` 用 `Form.Select` 选择，选项来源 `modelService.listOptions()`（`/models` 精简列表，按 provider 分组，对齐会话模型选择），提交以 `model_id` 透传。
- **MUST** 新增不提交 `enabled`（openapi `CreateAgentRequest` 无 enabled 字段）；编辑态才渲染 `Switch` 并经 `update` 提交启停。
- **MUST** `enabled` 在列表 / 卡片侧只读 `Tag` 展示（避免高频整行 PUT）。
- **MUST** 删除需 `Modal.confirm` 二次确认，成功后 `loadList()` 刷新以对齐服务端权威状态；失败 `Toast.error` 不刷新。
- **MUST** 详情弹窗用 `Descriptions`：先用列表数据即时展示，再 `getById` 异步覆盖为权威详情（失败仅 `Toast.error`，保留已展示数据）。
- **MUST** 详情弹窗内按 kind 渲染「已绑定 MCP」「已绑定 Skill」区块：枚举 `AgentDetail.mcps` / `skills`，空则展示「暂无绑定」；每行展示名称（MCP 附 endpoint）、启用状态 `Tag` 与「解绑」按钮。
- **MUST** 绑定经选择弹窗：候选源为 `mcpService.list` / `skillService.list`（首页大页 100），排除已绑定项后 `Table` 多选，确认后逐个调用 `bindMcp` / `bindSkill`，成功 `Toast.success` 并 `refreshDetail()` 刷新绑定集。
- **MUST** 解绑经 `Modal.confirm` 二次确认，成功后调用 `unbindMcp` / `unbindSkill` 并 `refreshDetail()`；失败 `Toast.error` 不刷新。
- **MUST NOT** 详情弹窗展示时间戳字段（后端契约无）。

### 空态

- **MUST** 列表为空且非加载中时展示 `FEmpty`，避免加载闪烁。

## 边界条件

- **列表为空 / 后端返回脏分页**：`items` 非数组时降级空数组，不崩溃。
- **删除后当前页删空**：删除成功后刷新当前页（`loadList()`），不追求回退上一页（首版简化）。
- **类型收窄**：禁止 `as any` / `as unknown as` / `@ts-ignore`。

## 未覆盖（留待后续）

- **租户筛选**：页面保留筛选外壳，本期不联动数据（`/agent/list` 无按租户过滤出参，登录态暂缺租户上下文）。
- **加载更多 / 无限滚动**：仅首屏首页 + 手动翻页。
- **绑定候选翻页/搜索**：绑定选择弹窗仅首页大页 100，不做候选分页与关键字搜索。

| 标识符 | 描述 |
|-------|------|
| `AgentSelectOption` | 待补充（自动修补） |