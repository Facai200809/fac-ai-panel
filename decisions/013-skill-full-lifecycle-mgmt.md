# 013-skill-full-lifecycle-mgmt

- 状态：Accepted

- 日期：2026-09-02

- Supersedes: 008-skill-management

## 背景与问题

ADR-008 定版时依据当时的后端 openapi，判定 skill「既无 create 也无 enable/disable 端点，技能由文件系统导入，插入点不在 API」，因此前端 `pages/skill/index.tsx` 只实现了 list/get/delete，明确不做新增/启停。

后端契约随后演进，openapi（`docs/external/openapi.yaml`）现已新增：

- `POST /skill/upload`：multipart/form-data 上传技能（`files` 可多个，必含 `SKILL.md`，其余按相对路径保留目录结构）+ 可选 `description`；校验扩展名白名单 → frontmatter 解析 → 同名检查 → 写文件 → 落库。这就是「本地导入 skill」的正式后端入口。

- `PUT /skill/{id}/enable` / `PUT /skill/{id}/disable`：启停技能。

- `PATCH /skill/{id}/visibility`：设置可见性 `private | tenant | global`（skill 允许 `global`，mcp 不允许）。

即 ADR-008「无新增/启停」的**前提假设已被后端推翻**，前端契约（`spec/skill.md` 仍写 MUST NOT 提供 create/enable/disable）与后端已脱节，页面缺少「添加/导入」入口，`enabled` 也只能只读展示。

待决策：skill 管理范围是否扩展到**上传新增 + 启停 + 可见性**，以对齐后端新契约？

## 决策

### 1. 范围扩展：skill 全生命周期管理

在 ADR-008 已覆盖的 list/get/delete 基础上，新增：

- **上传新增**：页面顶部提供「上传」入口，经 `POST /skill/upload` 以 multipart/form-data 提交本地 skill 的**单个 `.zip` 压缩包**（后端解压还原目录结构），可选 description。上传为**异步受理**：接口立即返回 `{job_id, status:"accepted"}`，解压/校验/落库由后端 worker 后台执行，前端经 `GET /skill/import/{id}` 轮询至终态。

- **启停**：`enabled` 由只读 Tag 升级为可交互开关（Switch / 二次确认），对应 `PUT /skill/{id}/enable|disable`。

- **可见性**：详情中展示并可设置 `private | tenant | global`，对应 `PATCH /skill/{id}/visibility`。

agent-skill 绑定/解绑仍归 agent 管理域（ADR-009），不在本 ADR 范围。

### 2. 数据层：新增 `upload / setEnabled / setVisibility`

- `schemas/skill.ts` 增加 zip 异步导入类型 `SkillImportStatus` / `SkillImportAcceptResponse` / `SkillImportStatusDto`（替代原 `UploadSkillResponse`）；`SkillApiDTO` 保持不变。

- `apis/skill.ts` 新增：

  - `upload(file: File, description?)` → `POST /skill/upload`（`Content-Type: multipart/form-data`，字段 `file`=单个 `.zip` + 可选 `description`）→ `SkillImportAcceptResponse`（`{job_id, status:"accepted"}`）

  - `getImportStatus(id)` → `GET /skill/import/{id}` → `SkillImportStatusDto`（`pending/claimed/completed/failed`，zip 异步轮询）

  - `setEnabled(id, enabled)` → `PUT /skill/{id}/enable|disable` → `SkillApiDTO`

  - `setVisibility(id, visible)` → `PATCH /skill/{id}/visibility`（body `{ visible }`）→ `SkillApiDTO`

  - 沿用 ADR-003：snake\_case 直连、`/api` proxy、`apis/base.ts` 错误规范化、JWT。

### 3. 页面：头部「上传」+ `enabled` 可交互 + 详情可见性

- 头部共右缘新增「上传技能」按钮（上传弹窗）。

- 网格/列表中的 `enabled` Tag 改为可交互开关，操作需二次确认后调 `setEnabled`，成功刷新、失败 Toast。

- 详情弹窗增加可见性（`private | tenant | global`）展示与编辑入口。

- 上传成功后 `loadList()` 刷新以对齐服务端权威状态。

### 备选方案对比

| 方案                                                          | 优点                           | 缺点                                                              | 是否采纳 |
| ----------------------------------------------------------- | ---------------------------- | --------------------------------------------------------------- | ---- |
| **A. 前端接入 upload/enable/disable/visibility，扩展示 ADR-008 范围** | 与后端新契约对齐；用户可在面板本地导入技能，形成运维闭环 | 需同步数据层与页面；契约从「只读 + 删除」升级为「全生命周期」                                | ✅    |
| B. 维持 ADR-008，不接上传/启停，仅由运维在后端导入                             | 前端改动最小                       | 与后端新契约脱节；用户无法自助导入，交互面窄                                          | ❌    |
| C. 仅接 upload，不做启停/可见性                                       | 工作量居中                        | openapi 已提供 enable/disable/visibility，半接入仍与契约不一致，`enabled` 继续只读 | ❌    |

## 理由

1. **后端契约已提供正式上传/启停/可见性入口**：`/skill/upload` 明确了「本地导入 skill」的落地路径，前端不接入即为事实上的契约脱节（同 ADR-008 §理由3 的反向——当时无端点故不做，现有端点则不做是错误的）。
2. **对齐 openapi 是数据层铁律（ADR-003）**：接口路径、入参、返回均直连 openapi；openapi 新增端点后前端应同步补齐，而非继续以旧假设冻结范围。
3. **多文件 multipart +** **`SKILL.md`** **校验语义清晰**：后端负责扩展名白名单、frontmatter 解析、同名检查、写盘落库，前端只负责选文件、组装 FormData、展示结果，职责合理。
4. **`enabled`** **从只读升为可交互是后端能力的直接体现**：enable/disable 端点存在则不应继续做假只读展示。
5. **agent-skill 绑定继续留在 agent 域（ADR-009）**：避免本 ADR 范围膨胀，与既有 ADR-007/008 对 mcp/skill 绑定的处理一致。

## 正面后果

- skill 页面达成全生命周期闭环：**上传 → 列表 → 启停 → 可见性 → 详情 → 删除**，可直接运维，无需依赖后端手工导入。

- 前端契约与后端 openapi 恢复一致，消除 spec MUST NOT create/enable 与 openapi 端点的冲突。

- 数据层新增方法沿用既有约定，改造成本低、模式可复制到后续管理域。

## 负面后果与缓解

- **上传校验依赖后端返回**：扩展名/同名等后端负责，前端若显示延迟 → 缓解：在前端做 `SKILL.md` 存在性预检，其余交后端错误 Toast。

- **启停为敏感写操作**：误触可能影响 catalog 构建 → 缓解：`setEnabled` 前二次确认（Modal.confirm）。

- **多文件上传体量**：大技能目录可能拖慢请求 → 缓解：上传期间 loading 态，禁止重复提交。

- **本 ADR 取代 008**：008 的 list/get/delete 与数据层约定仍有效 → 缓解：008 状态置 Superseded，其仍有效部分在本 ADR 继承引用，不重复抄写。

## 修订记录

| 日期         | 变更摘要                                                               |                                                                                                  |
| ---------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| 2026-09-02 | 初次建档（Accepted）：因后端 openapi 新增 `/skill/upload`、\`/skill/{id}/enable | disable`、`/skill/{id}/visibility\`，将 ADR-008「无新增/启停」范围扩展为 skill 全生命周期管理（上传新增 + 启停 + 可见性），取代 008。 |
| 2026-09-03 | 修订：后端把 skill 导入从「多文件 multipart」改为「单个 `.zip` 包异步受理」，新增 `GET /skill/import/{id}` 轮询；上传形态与数据层契约随之更新（`upload(file)` 受理 + 轮询至终态），范围不变。 |

