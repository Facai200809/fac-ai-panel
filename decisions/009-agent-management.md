# 009-agent-management

- 状态：Accepted
- 日期：2026-08-22

## 背景与问题

MAS 后端 openapi（`docs/external/openapi.yaml`）提供了 agent 定义的管理契约：`POST /agent/create`、`GET /agent/list`（分页）、`GET /agent/{id}`、`PUT /agent/{id}`、`DELETE /agent/{id}`，以及装配绑定动作 `PUT/DELETE /agent/{id}/mcp/{server_id}`、`PUT/DELETE /agent/{id}/skill/{skill_id}`。前端当前 `pages/agent/index.tsx` 仅为占位，无数据接入、无列表、无交互。需按 openapi 将 agent 管理接入数据层与页面，参考已完成的 MCP 页（ADR-007）与 Skill 页（ADR-008）实现与布局。

现状痛点与约束：

1. **无 agent 数据层**：前端无 `schemas/agent.ts`、无 `apis/agent.ts`，`/agent/*` 接口未消费。
2. **占位页面**：`pages/agent/index.tsx` 只有一句标题，列表 / 网格 / 新增 / 详情 / 编辑 / 删除均未实现。
3. **具备完整 CRUD 语义**：与 skill/mcp 不同，agent 有 `POST /agent/create`（创建 agent 定义）与 `PUT /agent/{id}`（全字段可选更新，含 `enabled`），故 agent 页可支持新增 + 编辑 + 启停。
4. **装配绑定接口无查询侧**：openapi 仅提供 `PUT/DELETE /agent/{id}/mcp/{server_id}`、`/skill/{skill_id}` 的绑定/解绑**动作**，**没有**「查询某 agent 已绑定哪些 mcp/skill」的 GET 端点；`AgentMeta`（GET /agent/{id} 返回）也不含绑定列表。因此「解绑」没有可枚举的数据源，无法做完整的绑定管理 UI。
5. **契约一致性**：沿用 ADR-003 数据层约定——snake_case 直连、无 `ApiResponse` 解包、`PaginatedResult<T>` 分页、`base URL = /api + Vite proxy`、JWT（ADR-004）。
6. **ID 类型**：openapi 将 agent/site/owner 相关 id 声明为 `integer/int64`，但项目既有约定（ADR-007 §2、ADR-008 §2、chat/agent/mcp/skill 各 schema）统一定义 `id: string`（雪花 ID 十进制字符串，后端序列化为 string）；支持型数值（`max_turns`/`max_cost_usd`/`tenant_id`/`owner_user_id`）按 number 建模。
7. **与装配绑定的关系**：agent 的 mcp/skill 绑定属「装配」层面（ADR-007/008 均将该绑定延期到 agent 管理域）。本期需明确是否一并落地。

待决策：agent 自身管理（分页列表 / 详情 / 新增 / 编辑 / 删除 / 启停）如何接入前端数据层与页面？范围是否含 mcp/skill 装配绑定/解绑？

## 决策

### 1. 范围界定：本期聚焦 agent 自身管理（全 CRUD + 启停），装配绑定留待后续

本期 ADR 覆盖 agent 定义自身生命周期：**分页列表（list）、单条详情（get）、新增（create）、编辑（update）、删除（delete）、启停（update 的 `enabled` 字段）**。

- **新增**：`POST /agent/create`，表单必填 `name`/`description`/`system_prompt`/`model`，可选 `max_turns`/`max_cost_usd`。
- **编辑**：`PUT /agent/{id}`，全字段可选更新（全量提交当前表单值）。
- **启停**：编辑器内通过 `enabled` 开关经 `PUT` 落库（agent 无独立 `/enable|disable` 端点，复用 update）。
- **删除**：`DELETE /agent/{id}`（软删）。
- **mcp/skill 装配绑定/解绑**：后端已补绑定查询——`GET /agent/{id}`（AgentDetail）返回完整绑定集 `mcps`/`skills`，列表接口 items 亦带绑定 brief 集（`AgentMcpBrief`/`AgentSkillBrief`）；「解绑」有可枚举数据源。**本期落地绑定/解绑 UI**：详情弹窗内按 kind 展示「已绑定 MCP/Skill」+ 选择弹窗绑定 + 二次确认解绑；动作按 HEAD 版 openapi 路径 `PUT/DELETE /agent/{id}/mcp|skill/{id}` 调用（最新 openapi 已删除动作端点、仅保留查询，见修订记录）。
- **租户筛选 Select**：与 MCP/Skill 页一致仅作外壳，本期不联动数据（见 ADR-007/008 §负面后果与缓解）。

### 2. 数据层：新增 `schemas/agent-management.ts` + `apis/agent.ts`，沿用 ADR-003 约定

> 命名说明：管理域类型文件为 `schemas/agent-management.ts` 而非 `schemas/agent.ts`——后者已被 AG-UI 传输表面契约（两段式通道，ADR-006，映射 `spec/f-ai-chat.md`）占用，`agent.ts` 承载聊天传输类型而非管理领域类型；管理 DTO 独立成叶子文件避免跨领域 schema 混用与 spec 契约冲突。

- `schemas/agent-management.ts`（纯叶子，无副作用）：
  - `AgentApiDTO`：对齐 openapi `AgentMeta`——`id`（string，雪花 ID 约定）、`tenant_id`、`owner_user_id`（string，雪花 ID 十进制字符串）、`name`、`description`、`system_prompt`、`model`、`max_turns`（number）、`max_cost_usd`（number，0=无限制）、`enabled`（boolean）。
  - 绑定相关：`AgentListDTO`（`extends AgentApiDTO`：`mcps?` / `skills?` 绑定 brief 集，对齐列表 items）、`AgentDetail`（`extends AgentApiDTO`：`mcps`/`skills` 完整绑定集，对齐 openapi `AgentDetail`）、`AgentMcpBrief` / `AgentSkillBrief`（列表入口绑定轻量展示项）。
  - `CreateAgentRequest`：对应对齐 openapi `CreateAgentRequest`（`name`/`description`/`system_prompt`/`model` 必填，`max_turns`/`max_cost_usd` 可选）。
  - `UpdateAgentRequest`：对应对齐 openapi `UpdateAgentRequest`（全字段可选，`name`/`description`/`system_prompt`/`model`/`ed`, `enabled`/`max_turns`/`max_cost_usd`）。
- `apis/agent.ts`：
  - `list({ page, per_page })` → `GET /agent/list` → `PaginatedResult<AgentListDTO>`（默认取首页，`items` 非数组时降级空数组，同 mcp.ts / skill.ts 防御模式）
  - `getById(id)` → `GET /agent/{id}` → `AgentDetail`（含完整绑定集）
  - `create(payload)` → `POST /agent/create` → `AgentApiDTO`
  - `update(id, payload)` → `PUT /agent/{id}` → `AgentApiDTO`
  - `remove(id)` → `DELETE /agent/{id}` → `AgentApiDTO`
  - `bindMcp`/`unbindMcp(id, serverId)` → `PUT|DELETE /agent/{id}/mcp/{server_id}` → `AgentApiDTO`；`bindSkill`/`unbindSkill(id, skillId)` → `PUT|DELETE /agent/{id}/skill/{skill_id}` → `AgentApiDTO`
  - 全部走 `apis/base.ts` 的 HTTP 错误规范化（`4xx/5xx → Error`），不新增解包；字段命名 `snake_case` 直连后端。

### 3. 页面：完善 `pages/agent/index.tsx`（参考 MCP / Skill 页布局）

- **网格 + 列表双视图外壳**：与 MCP/Skill 页一致，头部保留「新增」按钮 + 「租户筛选 Select（本期不联动）/ 网格 / 列表」切换外壳；默认网格。
- **网格卡片**：展示 `name`（标题）+ 启用 Tag + 模型 + 元信息（`max_turns` / `max_cost_usd`）+ 描述 + 底部「详情 / 编辑 / 删除」操作。
- **列表 Table**：列 `name` / `model` / `enabled` / `max_turns` / `max_cost_usd`，行内「详情 / 编辑 / 删除」。（不含时间戳列：openapi `AgentMeta` 无 `created_at`/`updated_at` 字段，区别于 skill/mcp。）
- **新增 / 编辑**：复用 `Modal + Form`（`CreateAgentRequest`/`UpdateAgentRequest` 字段）——`name`（必填）、`model`（必填）、`description`（必填）、`system_prompt`（必填可多行）、`max_turns`（数字，0=无限制）、`max_cost_usd`（数字，0=无限制）、编辑态追加 `enabled` Switch。
- **启停**：编辑器内 `enabled` Switch 变更后提交 `update`；列表/卡片侧对超一列只读 Tag（对齐 skill 只读展示，避免高频整行 PUT）。
- **删除**：`Modal.confirm` 二次确认后 `remove(id)`，成功后刷新；失败 Toast 展示后端错误。
- **详情**：`getById(id)` 后 `Modal` + `Descriptions` 全字段展示（含 `tenant_id`/`owner_user_id`/预算/启停），失败 Toast 展示错误。
- **空态**：`items` 为空用 `FEmpty`（对齐既有空态）。
- 视图切换（网格/列表）沿用 MCP/Skill 页既有交互。

### 备选方案对比

| 方案 | 优点 | 缺点 | 是否采纳 |
|------|------|------|----------|
| **A. 本期专注 agent 自身管理（全 CRUD + 启停），装配绑定另建 ADR/后续** | 范围清晰、界面语义完整可独立交付 | 绑定/解绑交互需另行补齐 | ✅ |
| B. 本期一并做 mcp/skill 装配绑定/解绑 UI | 一页搞定运维闭环 | 初判 openapi 无绑定查询端点；2026-08-24 确认后端 `GET /agent/{id}` 返回 AgentDetail 含完整绑定集（mcps/skills），否决条件解除 | ✅ |
| C. 本期只做线性查询（list/get/delete），不做新增/编辑 | 演进更小 | agent 具备 create/update 语义，不做新增/编辑浪费后端契约，运维闭环不完整 | ❌ |
| D. 数据层做 snake↔camel 映射 | 前端风格统一 | 违背 ADR-003「直连后端 snake_case」，映射泄漏字段、增维护成本 | ❌ |

## 理由

1. **agent 具备完整 CRUD 语义，应做全量正面支持**：与 skill/mcp 不同，openapi 对 agent 提供 `POST /agent/create` 与 `PUT /agent/{id}`，前端据实提供新增/编辑/启停，保证运维闭环（对齐 ADR-007/008「不做与后端不一致的假交互」精神——有接口才做交互）。
2. **绑定/解绑本期落地**：后端已补绑定查询——`GET /agent/{id}`（AgentDetail）返回完整绑定集 `mcps`/`skills`，列表 items 亦带绑定 brief 集；「解绑」有可枚举数据源，可正确渲染已绑列表并支撑绑定/解绑动作。动作端点按 HEAD 版 openapi 路径 `PUT/DELETE /agent/{id}/mcp|skill/{id}` 调用（最新 openapi 仅保留查询、动作端点已删除，前端按确认的既有路径对接）。
3. **沿用 ADR-003 数据层约定零改造成本**：与既有会话/消息/MCP/Skill 一致，走 snake_case 直连 + `PaginatedResult` + `/api` proxy，前端已有一套成熟拦截与分页范式，直接复用。
4. **`id` 沿用 string 雪花 ID 约定**：openapi 声明 int64，但项目既有 DTO 序列化均以 string 呈现蛇形 ID；前端统一 `string` 避免 number/string 混用与精度问题。`tenant_id`/`owner_user_id` 最新 openapi 为 string（雪花 ID 十进制字符串），前端按 string 建模；`max_turns`/`max_cost_usd` 保持 number（openapi int32/double）。
5. **「更新即启停」复用 update**：agent 无独立 enable/disable 端点，`UpdateAgentRequest.enabled` 即为唯一启停入口，编辑器内 Switch 变更后统一提交 `PUT /agent/{id}`，避免造独立启停假接口。
6. **按接口最小实现，取首页分页**：与 ADR-003 分页决策一致，首屏 `page=1` 满足主流程，「加载更多」按需后置。

## 正面后果

- agent 管理获得完整数据闭环：列表 → 详情 → 新增 → 编辑 → 启停 → 删除，均可直接操作后端。
- 数据层与 openapi `AgentMeta` / `CreateAgentRequest` / `UpdateAgentRequest` 一一镜像，后续后端字段变更只需改 schema。
- agent 管理页已含 mcp/skill 装配绑定/解绑，运维闭环完整（详情弹窗内枚举绑定集 + 选择弹窗绑定 + 二次确认解绑）。
- 与 MCP / Skill 页实现/布局同构，统一前端管理页维护模式。

## 负面后果与缓解

- **绑定/解绑动作按 HEAD 版路径调用**：→ 缓解：最新 openapi 已删除动作端点、仅保留查询；若后端后续对齐/变更动作端点，需同步修订 `apis/agent.ts` 路径与 spec/agent.md。
- **agent 页无独立启停端点，交互经编辑器提交**：→ 缓解：`enabled` 属更新字段，编辑器内开关统一走 `PUT` 落库；列表/卡片侧对只读 Tag，避免高频整行 PUT。
- **租户筛选 Select 本期不联动数据**：→ 缓解：`/agent/list` 无按租户过滤出参，且当前登录态未必有租户上下文；保留外壳，待租户上下文 / 对应出参就绪后接入（同 ADR-007/008）。

## 修订记录

| 日期 | 变更摘要 |
|------|----------|
| 2026-08-22 | 初次建档（Accepted）：agent 自身管理接入前端——scope 聚焦全 CRUD（list/get/create/update/delete）与启停（update.enabled）；mcp/skill 装配绑定/解绑因后端无「已绑定查询」端点、本期不含，留待后续 agent 装配域 ADR；数据层 schemas/agent.ts + apis/agent.ts 沿用 ADR-003；页面完善 pages/agent/index.tsx（参考 MCP/Skill 网格/列表布局）；security 沿用 JWT |
| 2026-08-23 | 修订（Accepted，实现与契约对齐）：§2 数据层文件名由 `schemas/agent.ts` 校正为 `schemas/agent-management.ts`——`agent.ts` 已被 AG-UI 传输表面契约（ADR-006，映射 spec/f-ai-chat.md）占用，管理 DTO 独立叶子文件避免跨领域混用与 spec 契约冲突；§3 列表 Table 列移除「更新时间」——openapi `AgentMeta` 无 `created_at`/`updated_at` 字段。此修订不影响决策实质，仅使决策存档与代码/契约一致。 |
| 2026-08-24 | 修订（Accepted，范围扩展 + 实现/契约对齐）：后端已补绑定查询（`GET /agent/{id}` 返回 AgentDetail 含完整绑定集 mcps/skills，列表 items 带 brief 集），「解绑」有可枚举数据源，mcp/skill 装配绑定/解绑由「本期不做」转为「本期落地」（决策§1、备选方案 B 采纳）；`tenant_id`/`owner_user_id` 按最新 openapi 由 number 校正为 string；绑定/解绑动作按 HEAD 版 openapi 路径调用（最新 openapi 已删除动作端点）。数据层补充 `AgentListDTO`/`AgentDetail`/`AgentMcpBrief`/`AgentSkillBrief` 与 bindMcp/unbindMcp/bindSkill/unbindSkill；页面详情弹窗内实现绑定/解绑 UI。此修订依据用户 2026-08-24 明确要求落地绑定/解绑逻辑。 |