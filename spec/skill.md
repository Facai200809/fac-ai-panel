# Skill 管理行为契约

> 本契约描述 skill 管理领域（`schemas/skill.ts`、`apis/skill.ts`、`services/skill.ts`、`pages/skill/`）对外暴露的确定性行为。
> 决策依据见 [decisions/008-skill-management.md](../decisions/008-skill-management.md)。
> 接口对齐真实后端 openapi（`docs/external/openapi.yaml`）：分页 `GET /skill/list`、查单条 `GET /skill/{id}`、删除 `DELETE /skill/{id}`。

## 模块职责

- **schemas/skill.ts**：skill 领域纯类型（`SkillApiDTO` + `SkillSource` / `SkillTrust` 字符串别名），无逻辑无副作用；字段命名遵循后端 `snake_case` 约定。**不提供 CreateSkillRequest**（openapi 无 create 端点，skill 由文件系统导入，插入点不在 API）。
- **apis/skill.ts**：skill 接口路径声明（`GET /skill/list`、`GET /skill/{id}`、`DELETE /skill/{id}`），入参 / 返回引用 schemas；经统一 axios 实例（`apis/base.ts`），后端裸返回。
- **services/skill.ts**：业务编排层，透传 apis；错误 `throw new Error` 上抛；**不持有状态**。
- **pages/skill/index.tsx**：Skill 管理页，Semi 网格卡片 / `Table` 列表双视图 + `Descriptions` 详情弹窗 + `Modal.confirm` 删除二次确认；数据经 `skillService`（pages 不直接依赖 apis）。

## 对外导出（契约标识符）

### schemas

- `SkillSource`（type：`string`）—— openapi `SkillApiDTO.source`，后端未约束枚举值集合
- `SkillTrust`（type：`string`）—— openapi `SkillApiDTO.trust`，后端未约束枚举值集合
- `SkillApiDTO`（interface：`id` / `name` / `description` / `source` / `trust` / `enabled` / `version` / `author` / `created_at` / `updated_at`）

### apis

- `skillApi.list(params?: SkillListParams)` → `PaginatedResult<SkillApiDTO>`（`items` 非数组时降级为空数组）
- `skillApi.getById(id: string)` → `SkillApiDTO`
- `skillApi.remove(id: string)` → `SkillApiDTO`（返回被删对象）

### services

- `skillService.list / getById / remove`（透传 `skillApi`；**不**持有状态）

### pages

- `SkillPage`（`React.FC`）：网格 / 列表双视图 + 详情 + 删除；数据经 `skillService`。

## 关键行为约定

### 范围边界

- **MUST NOT** 提供 create / enable / disable 操作：openapi 无 skill 的 create / enable / disable 端点（skill 由文件系统导入，插入点不在 API）。
- **MUST** `enabled` 仅作只读展示（`Tag`），不做可交互开关。

### 类型约定

- **MUST** `SkillApiDTO.id` 用 `string`（openapi 虽声明 int64，但项目既有约定统一为雪花 ID 十进制字符串，见决策 008 理由#4）。

### 列表与分页

- **MUST** `apis/skill.ts` 的 `list` 沿用 `PaginatedResult` 守卫（`items` 非数组降级为空数组），对齐 `message.ts` / `mcp.ts` 模式。
- **MUST** 页码从 1 开始（与项目既有 `conversation/list` / `mcp/list` 约定一致）。

### 分层

- **MUST** 依赖方向：`schemas/skill.ts`（叶子）← `apis/skill.ts` ← `services/skill.ts` ← `pages/skill/`。
- **MUST NOT** pages 直接依赖 apis（legal 依赖方向仅 `pages → components/services/stores/schemas`）。
- **MUST NOT** schemas import 任何上层（含 Semi-UI）。

### 页面交互

- **MUST** 信任级别用 `Tag` + 颜色：`trusted → green`、`untrusted → red`、未知回退 `blue`。
- **MUST** 删除需 `Modal.confirm` 二次确认，成功后 `loadList()` 刷新以对齐服务端权威状态；失败 `Toast.error` 不刷新。
- **MUST** 详情弹窗用 `Descriptions`：先用列表数据即时展示，再 `getById` 异步覆盖为权威详情（失败仅 `Toast.error`，保留已展示数据）。

### 空态

- **MUST** 列表为空且非加载中时展示 `FEmpty`，避免加载闪烁。

## 边界条件

- **列表为空 / 后端返回脏分页**：`items` 非数组时降级空数组，不崩溃。
- **删除后当前页删空**：删除成功后刷新当前页（`loadList()`），不追求回退上一页（首版简化）。
- **类型收窄**：禁止 `as any` / `as unknown as` / `@ts-ignore`。
- **信任未知值**：`trust` 为后端未覆盖的新值时仍展示原文，颜色回退 `blue`。

## 未覆盖（留待后续）

- **agent-skill 绑定 / 解绑**（`/agent/{id}/skill/{skill_id}`）：划归 agent 管理域，另建 ADR。
- **新增 skill**：openapi 无 create 端点，skill 由文件系统导入（插入点不在 API）。
- **租户筛选**：页面保留筛选外壳，本期不联动数据（`/skill/list` 无按租户过滤出参，登录态暂缺租户上下文）。
- **加载更多 / 无限滚动**：仅首屏首页 + 手动翻页。