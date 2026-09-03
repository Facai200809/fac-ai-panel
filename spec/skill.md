# Skill 管理行为契约

> 本契约描述 skill 管理领域（`schemas/skill.ts`、`apis/skill.ts`、`services/skill.ts`、`pages/skill/`）对外暴露的确定性行为。
> 决策依据见 [decisions/013-skill-full-lifecycle-mgmt.md](../decisions/013-skill-full-lifecycle-mgmt.md)（取代 [008](../decisions/008-skill-management.md) 的「无新增/启停」范围结论）。
> 接口对齐真实后端 openapi（`docs/external/openapi.yaml`）：分页 `GET /skill/list`、查单条/删除 `GET|DELETE /skill/{id}`、上传 `POST /skill/upload`（.zip 异步受理）、导入状态 `GET /skill/import/{id}`、启停 `PUT /skill/{id}/enable|disable`、可见性 `PATCH /skill/{id}/visibility`。

## 模块职责

- **schemas/skill.ts**：skill 领域纯类型（`SkillApiDTO` + `SkillSource` / `SkillTrust` 字符串别名 + zip 异步导入 `SkillImportStatus` / `SkillImportAcceptResponse` / `SkillImportStatusDto`），无逻辑无副作用；字段命名遵循后端 `snake_case` 约定。skill 通过 `POST /skill/upload` 本地导入（.zip 异步），**不提供**其字段模型之外的 create 表单。

- **apis/skill.ts**：skill 接口路径声明（`GET /skill/list`、`GET /skill/{id}`、`DELETE /skill/{id}`、`POST /skill/upload`、`GET /skill/import/{id}`、`PUT /skill/{id}/enable|disable`、`PATCH /skill/{id}/visibility`），入参 / 返回引用 schemas；经统一 axios 实例（`apis/base.ts`），后端裸返回。

- **services/skill.ts**：业务编排层，透传 apis；错误 `throw new Error` 上抛；**不持有状态**。

- **pages/skill/index.tsx**：Skill 管理页，Semi 网格卡片 / `Table` 列表双视图 + 上传入口（.zip 受理后轮询至终态）+ `enabled` 可交互开关 + 可见性 + `Descriptions` 详情弹窗 + `Modal.confirm` 删除二次确认；数据经 `skillService`（pages 不直接依赖 apis）。

- **pages/skill/skill-upload-modal.tsx**：上传弹窗私有组件（props 回调式）：选单个 `.zip` + 可选 `description`，经 `props.onUpload` 受理并轮询到终态，中途展示进度、成功回调 `onImported`、失败展示 `error_message`。

## 对外导出（契约标识符）

### schemas

- `SkillSource`（type：`string`）—— openapi `SkillApiDTO.source`，后端未约束枚举值集合

- `SkillTrust`（type：`string`）—— openapi `SkillApiDTO.trust`，后端未约束枚举值集合

- `SkillApiDTO`（interface：`id` / `name` / `description` / `source` / `trust` / `enabled` / `version` / `author` / `created_at` / `updated_at`）

- `SkillImportStatus`（type：`'pending' | 'claimed' | 'completed' | 'failed'`）—— zip 异步导入任务状态

- `SkillImportAcceptResponse`（interface：`job_id` / `status`（恒 `'accepted'`））—— upload 受理响应

- `SkillImportStatusDto`（interface：`job_id` / `status` / `error_message?` / `file_count?` / `skill_name?`）

### apis

- `skillApi.list(params?: SkillListParams)` → `PaginatedResult<SkillApiDTO>`（`items` 非数组时降级为空数组）

- `skillApi.getById(id: string)` → `SkillApiDTO`

- `skillApi.remove(id: string)` → `SkillApiDTO`（返回被删对象）

- `skillApi.upload(file: File, description?: string)` → `SkillImportAcceptResponse`（`multipart/form-data`，字段 `file`=单个 `.zip` + 可选 `description`；受理后异步）

- `skillApi.getImportStatus(id: string)` → `SkillImportStatusDto`（`GET /skill/import/{id}`，zip 异步轮询）

- `skillApi.setEnabled(id: string, enabled: boolean)` → `SkillApiDTO`（`PUT /skill/{id}/enable|disable`）

- `skillApi.setVisibility(id: string, visible: SkillVisibility)` → `SkillApiDTO`（`PATCH /skill/{id}/visibility`，body `{ visible }`）

### services

- `skillService.list / getById / remove / upload / getImportStatus / setEnabled / setVisibility`（透传 `skillApi`；**不**持有状态）

### pages

- `SkillPage`（`React.FC`）：网格 / 列表双视图 + 上传（.zip 轮询）+ 启停 + 可见性 + 详情 + 删除；数据经 `skillService`。

- `SkillUploadModalProps`（interface：`visible` / `onCancel` / `onUpload(file, description, onStatus?)` / `onImported(skillName?)`）—— 上传弹窗 props 契约。

## 关键行为约定

### 范围边界

- **MUST** 提供「上传新增」：经 `POST /skill/upload` 以 `multipart/form-data` 提交**单个** **`.zip`** **技能包**，可选 `description`。zip 为异步受理：接口立即返回 `{job_id, status:"accepted"}`，解压 / 扩展名白名单 / frontmatter 解析 / 同名检查 / 写盘落库由后端 worker 后台执行。

- **MUST** 上传后按 `GET /skill/import/{job_id}` 轮询至终态（`pending/claimed/completed/failed`）：`completed` 关闭弹窗 + Toast + 刷新列表；`failed` 在弹窗内展示 `error_message` 保持可重试；进度 `pending/claimed` 展示「排队 / 解压校验中」。

- **MUST** `enabled` 为可交互开关（对应 `PUT /skill/{id}/enable|disable`），不再只读展示。

- **MUST** 提供可见性设置（`private | tenant | global`，对应 `PATCH /skill/{id}/visibility`）。

- **MUST NOT** 提供额外 create 端点无关的自定义表单字段（上传以文件为主，无独立 create 表单）。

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

- **MUST** 上传弹窗：供用户选择**单个** **`.zip`** **技能包** + 可选 `description`；前端仅校验 `.zip` 后缀（无法本地解压预检 `SKILL.md`）；上传受理后弹窗内轮询导入状态并展示进度，loading 禁止重复提交；`completed` 后 `Toast.success` 并 `loadList()` 刷新，`failed` / 超时展示后端 `error_message` / 超时提示，可重试。

- **MUST** `enabled` 开关（Switch）操作前 `Modal.confirm` 二次确认，成功后刷新、失败 `Toast.error`。

- **MUST** 可见性在详情弹窗中展示并可编辑（`private | tenant | global`），保存调 `setVisibility` 后刷新详情。

### 空态

- **MUST** 列表为空且非加载中时展示 `FEmpty`，避免加载闪烁。

## 边界条件

- **列表为空 / 后端返回脏分页**：`items` 非数组时降级空数组，不崩溃。

- **删除后当前页删空**：删除成功后刷新当前页（`loadList()`），不追求回退上一页（首版简化）。

- **类型收窄**：禁止 `as any` / `as unknown as` / `@ts-ignore`。

- **信任未知值**：`trust` 为后端未覆盖的新值时仍展示原文，颜色回退 `blue`。

## 未覆盖（留待后续）

- **agent-skill 绑定 / 解绑**（`/agent/{id}/skill/{skill_id}`）：划归 agent 管理域，另建 ADR。

- **目录 / 批量文件选择上传**：首版与后端 zip 异步一致，上传为单个 `.zip` 包（前端不本地解压）。

- **租户筛选**：页面保留筛选外壳，本期不联动数据（`/skill/list` 无按租户过滤出参，登录态暂缺租户上下文）。

- **加载更多 / 无限滚动**：仅首屏首页 + 手动翻页。

| 标识符                         | 描述                                                                                                                                           | <br />   | <br />                                               |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | :------- | :--------------------------------------------------- |
| `SkillVisibility`           | \`'private'                                                                                                                                  | 'tenant' | 'global'`联合类型，技能的可见性范围（详情弹窗可编辑，调`setVisibility\` 保存） |
| `SkillImportStatus`         | `'pending' \| 'claimed' \| 'completed' \| 'failed'`，zip 导入任务状态（`GET /skill/import/{id}` 轮询用）                                                 | <br />   | <br />                                               |
| `SkillImportAcceptResponse` | upload 受理响应：`{ job_id, status:'accepted' }`                                                                                                  | <br />   | <br />                                               |
| `SkillImportStatusDto`      | 导入状态查询：`{ job_id, status, error_message?/file_count?/skill_name? }`                                                                          | <br />   | <br />                                               |
| `SkillUploadModalProps`     | 上传弹窗 props：`visible`/`onCancel`/`onUpload(file, description, onStatus?)`/`onImported(skillName?)`，选单个 `.zip` 经 `POST /skill/upload` 受理后轮询到终态 | <br />   | <br />                                               |

