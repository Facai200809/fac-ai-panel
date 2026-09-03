# 008-skill-management

- 状态：Superseded by 013-skill-full-lifecycle-mgmt
- 日期：2026-08-22

## 背景与问题

MAS 后端 openapi（`docs/external/openapi.yaml`）提供了 skill 的查询与管理契约：`GET /skill/list`（分页）、`GET /skill/{id}`（详情）、`DELETE /skill/{id}`（软删 + 删文件目录）。前端当前 `pages/skill/index.tsx` 仅为一行标题占位，无数据接入、无列表、无任何交互。需按 openapi 将 skill 管理真正接入数据层与页面，并参考已完成的 MCP 页（ADR-007）实现与布局。

现状痛点与约束：

1. **无 skill 数据层**：前端无 `schemas/skill.ts`、无 `apis/skill.ts`，`/skill/*` 接口完全未消费。
2. **占位页面**：`pages/skill/index.tsx` 只有一句标题，列表 / 网格 / 删除 / 详情均未实现。
3. **无「新增/启用」语义**：openapi 中 skill **没有** create / enable / disable / inspect 类端点（skill 由文件系统导入，插入点不在 API）。`SkillApiDTO.enabled` 仅是展示字段，无对应启停接口。
4. **契约一致性**：本次接入须沿用既有数据层约定（ADR-003）——snake_case 直连、无 `ApiResponse` 解包、`PaginatedResult<T>` 分页、`base URL = /api + Vite proxy`、JWT（ADR-004）。
5. **ID 类型**：openapi 将 skill `id` 声明为 `integer/int64`，但项目既有约定（ADR-007 §2、chat/agent/mcp 各 schema）统一定义 `id: string`（雪花 ID 十进制字符串，后端序列化为 string）——skill 应保持一致，避免前端出现 number/string 混用。
6. **与 Agent 的绑定关系**：openapi 通过 `/agent/{id}/skill/{skill_id}` 在 agent 侧绑定/解绑 skill，与「skill 自身管理」是两个层面，需明确本 ADR 的范围边界（同 ADR-007 对 mcp 的处理）。

待决策：skill 自身管理（分页列表 / 详情 / 删除）如何接入前端数据层与页面？范围是否含 agent-skill 绑定/解绑交互？

## 决策

### 1. 范围界定：本期聚焦 skill 自身查询与管理

本期 ADR 只覆盖 skill 自身生命周期：**分页列表（list）、单条详情（get）、删除（delete）**。

- **不含「新增」**：openapi 无 `POST /skill/create`，skill 由文件系统导入，插入点不在 API，前端不提供新增入口。
- **不含「启停」**：openapi 无 `/skill/{id}/enable|disable`，`enabled` 仅作只读状态展示（Tag），不做可交互 Switch。
- agent-skill 绑定/解绑（`/agent/{id}/skill/{skill_id}`）属 **agent 管理域**，应在 Agent 管理页面落地；本 ADR 只约定数据层预留思路，不做绑定 UI，由后续 agent 管理 ADR 承接（同 ADR-007 对 mcp-agent 的处理）。

> 若后续确认「本期就要在本页做 agent 绑定」，再修订本 ADR 扩展范围（见修订记录）。

### 2. 数据层：新增 `schemas/skill.ts` + `apis/skill.ts`，沿用 ADR-003 约定

- `schemas/skill.ts`（纯叶子，无副作用）：
  - `SkillApiDTO`：对齐 openapi——`id`（string，沿用雪花 ID 约定）、`name`、`description`、`source`、`trust`、`enabled`、`version`、`author`、`created_at`、`updated_at`。不含 `base_dir` / `location` 等内部路径（openapi 明确注释）。
  - `source` / `trust` / `version` 等以 `string` 起步，不前置枚举建模（openapi 未约束值集合）；`enabled` 为 `boolean`。
- `apis/skill.ts`：
  - `list({ page, per_page })` → `GET /skill/list` → `PaginatedResult<SkillApiDTO>`（默认取首页，`items` 非数组时降级空数组，同 mcp.ts / message.ts 防御模式）
  - `getById(id)` → `GET /skill/{id}` → `SkillApiDTO`
  - `remove(id)` → `DELETE /skill/{id}` → `SkillApiDTO`（删除返回被删对象）
  - 全部走 `apis/base.ts` 的 HTTP 错误规范化（`4xx/5xx → Error`），不新增解包。
  - 字段命名 `snake_case` 直连后端，不做映射。

### 3. 页面：完善 `pages/skill/index.tsx`（参考 MCP 页布局）

- **网格 + 列表双视图外壳**：与 MCP 页一致，头部保留「租户筛选 Select（本期不联动）/ 网格 / 列表」切换外壳；本期网格为先（MCP 页亦默认网格），列表态补齐。
- **网格卡片**：展示 `name`（标题）+ 状态 Tag（`trust` / `enabled` 渲染）+ 元信息（`version` / `author` / `source`）+ 描述 + 底部「查看详情 / 删除」操作。
- **列表 Table**：列 `name` / `version` / `author` / `source` / `trust` / `enabled` / `created_at`，行内「查看详情 / 删除」。
- **删除**：行操作（或弹窗）经 `Modal.confirm` 二次确认后 `remove(id)`，成功后刷新列表；失败 Toast 展示后端错误。
- **详情**：调用 `getById(id)` 弹出 `Modal`/`Drawer` 展示字段，失败 Toast 展示错误。
- **空态**：`items` 为空用 `FEmpty`（对齐既有空态）。
- 视图切换（网格/列表）沿用 MCP 页既有交互。

### 备选方案对比

| 方案 | 优点 | 缺点 | 是否采纳 |
|------|------|------|----------|
| **A. 本期聚焦 skill 自身管理（list/get/delete），agent 绑定另建 ADR** | 范围清晰、评审面小、可独立交付 | agent 绑定交互需另立工作项 | ✅ |
| B. 本期一并做 agent-skill 绑定/解绑 UI | 一页搞定运维闭环 | 范围膨胀、耦合 agent 管理域、评审复杂度高 | ❌ |
| C. 本期提供「新增 skill」入口 | 表单齐全 | openapi 无 create 端点，skill 由文件系统导入，前端新增无对应后端语义 | ❌ |
| D. 数据层做 snake↔camel 映射 | 前端风格统一 | 违背 ADR-003「直连后端 snake_case」，映射泄漏字段、增维护成本 | ❌ |

## 理由

1. **范围收敛利于本行政主线交付**：skill 自身查询与管理是独立、可评审、可验收的一块；agent 绑定依赖「agent 管理域」语义，二者拆开才好各自把关（同 ADR-007 决策中的 mcp-agent 处理）。
2. **沿用 ADR-003 数据层约定零改造成本**：与既有会话/消息/MCP 一致走 snake_case 直连 + `PaginatedResult` + `/api` proxy，前端已有一套成熟拦截与分页范式，直接复用。
3. **skill 无 create/enable 接口是后端语义**：skill 由文件系统导入，插入点不在 API；`enabled` 仅只读展示。前端据此不提供「新增/启停」，避免出现与后端不一致的假交互（同 ADR-007 §理由4「不做前端侧假成功」精神）。
4. **`id` 沿用 string 雪花 ID 约定**：openapi 声明 int64，但项目既有 DTO 序列化均以 string 呈现蛇形 ID；前端统一 `string` 避免 number/string 混用与精度问题。
5. **按接口最小实现，只取首页分页**：与 ADR-003 分页决策一致，首屏 `page=1` 满足主流程，「加载更多」按需后置。

## 正面后果

- skill 管理获得真实数据闭环：列表 → 详情 → 删除，均可直接操作后端。
- 数据层与 openapi `SkillApiDTO` 一一镜像，后续后端字段变更只需改 schema。
- 为 agent-skill 绑定等后续管理页提供可复制的「schemas + apis + page + 分页/网格」模式。
- 与 MCP 页实现/布局同构，降低前端维护概念成本。

## 负面后果与缓解

- **agent-skill 绑定本期不含**：→ 缓解：在 Agent 管理 ADR 承接绑定/解绑 UI；本 ADR 取舍 record 标注边界。
- **无新增/启停能力，页面功能面看似窄**：→ 缓解：这是后端契约决定的（skill 由文件系统导入），前端明确不做假交互；本行政主线的可交付是「查询 + 删除」完整闭环。
- **租户筛选 Select 本期不联动数据**：→ 缓解：`/skill/list` 无按租户过滤出参，且当前登录态未必有租户上下文；保留外壳，待租户上下文 / 对应出参就绪后接入（同 ADR-007）。

## 修订记录

| 日期 | 变更摘要 |
|------|----------|
| 2026-08-22 | 初次建档（Proposed）：skill 自身管理接入前端——scope 聚焦 list/get/delete，agent 绑定另建 ADR，无新增/启停；数据层 schemas/skill.ts + apis/skill.ts 沿用 ADR-003；页面完善 pages/skill/index.tsx（参考 MCP 页网格/列表布局）；security 沿用 JWT |