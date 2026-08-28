# 011-llm-model-management

- 状态：Accepted
- 日期：2026-08-27

## 背景与问题

MAS 后端 openapi（`docs/external/openapi.yaml`）提供了 `/llm/*` 提供方与模型的完整 CRUD 契约，且**全部**标注 `x-auth: super_admin`：提供方 `Provider`（`/llm/providers`，创建时 RSA 加密 api-key 落库）、模型 `Model`（`/llm/models`，创建必填 `provider_id`，另含 `/llm/models/{id}/default` 设全局默认兜底模型）。同时存在 `/models`（`x-auth: jwt`，登录用户可见的精简模型 `ModelOption` 三字段：`model_id` / `model_name` / `provider_name`），专供前端模型选择控件使用，不走 `/llm` 超管前缀。

现状痛点与约束：

1. **前端无任何 LLM 模型/提供方管理页**：`schemas/`、`apis/`、`services/`、`pages/` 均无 provider / model 相关文件，`/llm/*` 超管接口完全未消费，模型全部由后端/外部线下配置，超管无法在平台上管理与发放模型。
2. **模型强依赖提供方**：`CreateModelRequest` 必填 `provider_id`，模型必须挂在一个提供方之下；没有提供方无从谈起「可用模型」。
3. **平台不支持 BYOK**：权限指南与需求明确，本平台**不提供个人自带 key（BYOK）**——普通用户不应感知也不应填写 `provider` / `api_key`。可用模型只能由**超管统一配置**，普通用户仅从一个受管控的精简列表中选择。这能显著降低普通用户心智负担（不必理解 base_url / api_key / provider 适配名）。
4. **chat 模型选择现为静态占位**：`input-configure-area.tsx` 的 `MODEL_OPTIONS` 是 `gpt-4o` / `claude-3.5` 占位数据（spec/f-ai-chat.md §输入框配置区为纯页面占位版），未接后端真实列表；`services/chat.ts` 存在 `DEFAULT_MODEL = 'gpt-4o-mini'` 兜底。
5. **数据层与 MCP/Skill/Agent/租户/用户管理同源**：已有「schemas + apis + services + page + RequireRole + 菜单 roles」成熟范式（ADR-007/008/009/010），直接复用。

待决策：超管「模型管理」页面如何组织（单页 vs 多页）？Provider 与 Model 两域的空间与交互布局？「不支持 BYOK」落到前端哪一层（仅隐藏配置 vs chat 选择控件接入真实数据）？

## 决策

### 1. 范围：新建 super_admin 专属「模型管理」单页，承载 Provider + Model 两域完整 CRUD

本期实现 `pages/model`「模型管理」页（超管读写，`x-auth: super_admin`），覆盖：

- **Provider 提供方**：创建（`api-key` 明文入参、gateway RSA 加密落库）、分页列表、查单条、更新（可选重加密 api_key）、删除（软删，需先处理其下模型）。
- **Model 模型**：创建（必填 `provider_id`）、分页列表、查单条、更新、删除（软删）、**设为全局默认兜底模型**（`POST /llm/models/{id}/default`，事务先清后置）。

明确排除（后端无对应契约 / 非本期）：
- **BYOK 个人凭据体系**：本期不做任何个人 / 普通用户 api_key 录入与配置入口。
- **模型连通性 / 连通测试**：openapi 无对应接口，本期不实现。
- **provider / model 启用停用**：openapi 仅约束模型 `is_default`（全局兜底标记），无 status 字段，本期不引入启停语义。

### 2. 页面结构：单页左右布局（左 Provider sidebar + 右 Model 网格卡片）

「模型管理」采用**单页双域、左右联动布局**（用户明确，区别于 tenant/user 的单视图独立页）：
- **左栏（约 40% 宽，形似窄 sidebar）**：`Provider` 提供方列表。每项展示 `name` / `provider` 适配名；顶部「新增提供方」入口；行操作「编辑 / 删除」（删除二次确认）。选中某项高亮。
- **右栏（约 60% 宽，网格卡片 `CardGrid`）**：`Model` 模型卡片列表，展示**当前选中 Provider 下的模型**；每张卡片含 `model_name` / `provider` 名 / `is_default` 标记；操作「编辑 / 删除 / 设为默认兜底」。顶部「新增模型」入口（新模型的 `provider_id` 默认取左侧当前选中项）。
- **联动与空态**：默认选中左侧首个 Provider；左侧切换选中项 → 右侧重新加载该 Provider 的模型；无 Provider 时右侧为空态并引导先新增提供方。
- 新增 / 编辑均用 `Modal + Form`（与 tenant/agent 页同构），提交成功刷新对应侧列表，失败 Toast 且弹窗不关、输入保留。

### 3. 权限边界：仅 `super_admin`，route + menu + 接口三重兜底

- 菜单入口：`PAGE_ITEMS` 新增「模型管理」，`roles: ['super_admin']`（对齐 `/llm/*` 的 `x-auth: super_admin`）。
- 路由：`routes.tsx` 新增 `/model`，用 `<RequireRole roles={['super_admin']}>` 包裹（复用 ADR-010 §2 的 RouteRole 守卫）。
- 业务操作不因前端隐藏而跳过：接口 401 → 清登录跳登录；403 / 404 → 「无权 / 不存在」兜底提示。role 只从 auth store 读取，不解析 JWT。

### 4. 数据层：独立 schemas/apis/services，字段 snake_case 直连

- **schemas**：`schemas/provider.ts` + `schemas/model.ts`（与 openapi 域一一对应，独立文件，循 ADR-009 约定）：
  - `provider.ts`：`ProviderApiDTO`（`id` / `name` / `provider` / `base_url`，响应**不含 api_key 明文**）、`CreateProviderRequest`（`name` / `base_url` / `provider` / `api_key` 必填）、`UpdateProviderRequest`（全字段可选，`api_key` 提供时重加密落库、None 不更新）。
  - `model.ts`：`ModelApiDTO`（`id` / `model_name` / `provider_id` / `is_default`）、`CreateModelRequest`（`model_name` / `provider_id` 必填）、`UpdateModelRequest`（`model_name` / `provider_id` 可空）。
- **apis**：`apis/provider.ts` + `apis/model.ts`，走 `apis/base.ts` HTTP 错误规范化：
  - `provider`: `list({page, per_page})` → `PaginatedResult<ProviderApiDTO>`；`getById` → `GET /llm/providers/{id}`；`create` → `POST /llm/providers`；`update` → `PUT /llm/providers/{id}`；`remove` → `DELETE /llm/providers/{id}`。
  - `model`: `list({page, per_page})` → `PaginatedResult<ModelApiDTO>`；`getById` → `GET /llm/models/{id}`；`create` → `POST /llm/models`；`update` → `PUT /llm/models/{id}`；`remove` → `DELETE /llm/models/{id}`；`setDefault` → `POST /llm/models/{id}/default`。
- **services**：`services/provider.ts` + `services/model.ts`，透传 apis，无状态可单测（pages 不直接依赖 apis，循架构红线）。
- ID 一律稳定字符串（雪花十进制字符串，对齐项目约定）；`created_at`/`updated_at` int64 展示于左栏 Provider 项。
- **右栏模型「provider 名」展示**：`ModelApiDTO` 无 `provider_name` 字段，由左栏当前选中 Provider 的 `name` 直接提供，无需额外合并。

### 5. 「不支持 BYOK」完整落地：chat 模型选择接入真实 `/models` 列表

在本次管理页落地之外，**顺带**将 chat 输入框配置区的模型选择（`input-configure-area.tsx` 的静态 `MODEL_OPTIONS`）切换到后端 `/models` 精简列表（`ModelOption`：`model_id` / `model_name` / `provider_name`，`x-auth: jwt`）：

- 模型选项数据源改为 `/models` 真实接口（经 `schemas/model-option.ts` + `apis` + `services`），并在 `f-ai-chat` 挂载时拉取刷新；移除静态占位 `gpt-4o` / `claude-3.5`。
- 选项 value 用 `model_id`（字符串），label 用 `model_name`，必要时附 `provider_name` 区分同名模型。
- **普通用户零 key 心智**：选择控件只列超管配好的模型，前端无任何个人 `provider` / `api_key` 录入入口；`/models` 已由后端只返回超管启用的模型项。
- chat 发送时的 `model` 参数与此选择联动（替换 `DEFAULT_MODEL` 兜底逻辑，`DEFAULT_MODEL` 仅在无选择时作最后兜底）。
- 该改动涉及 `spec/f-ai-chat.md` §输入框配置区契约更新（由纯占位 → 接真实数据），属本次范围。

### 备选方案对比

| 方案 | 优点 | 缺点 | 是否采纳 |
|------|------|------|----------|
| **A. 单页双域左右布局（左 Provider sidebar + 右 Model 卡片），顺带接入 chat 模型选择** | 一个超管入口承载 provider+model 强关联管理，模型依存提供方一目了然；顺手落实「不支持 BYOK」到选择控件 | 单页默认交互较重；chat 选择接入扩大了本次范围 | ✅ |
| B. 两个独立页面（提供方管理 + 模型管理） | 每页字段简单、独立路由 | 菜单多一项；新建模型时跨页选 provider 需跳转，割裂强关联 | ❌ |
| C. 单页但用 Tab 切换 Provider / Model | 布局简单 | 隐藏了 provider→model 的依赖关系，无法「选中提供方看其模型」的联动心智 | ❌ |
| D. 只做管理页，不动 chat 选择占位 | 范围最小 | 普通用户仍看不到受管控模型，与「不支持 BYOK + 超管发放模型」闭环脱节；占位模型选择会误导 | ❌ |
| E. Provider 不纳入本期，只做 Model | model 无法指定 provider_id（必填） | 技术上不可行，模型必须有 provider 归属 | ❌ |

## 理由

1. **模型强依赖提供方，两域必须同页呈现**：`provider_id` 是模型创建的硬约束，单页左右联动（选 Provider → 看其 Model）比两个独立页 / Tab 更能表达这种依赖，减少「不知模型挂在哪家」的心智负担。
2. **「不支持 BYOK」是业务硬约束，前端必须显式收敛**：可用模型只由超管 `/llm/*` 配置，普通用户仅从 `/models` 精简列表选择、无任何 key 配置入口。把 chat 选择控件从占位切到真实列表是这个闭环的最后一段，否则超管配的模型普通用户根本选不到。
3. **权限边界照抄 tenant 管理范式**：`/llm/*` 全 `super_admin`，`RequireRole(['super_admin'])` + 菜单 `roles` + 接口 403 兜底三重一致，与 ADR-010 §2 完全对齐，零新机制。
4. **数据层沿用 ADR-003 约定零改造成本**：snake_case 直连 + `PaginatedResult` + `/api` proxy + JWT，与 mcp/skill/agent/tenant 完全同构；独立 schemas/apis/services 文件与 openapi 域一一对应。
5. **避免过度设计**：后端无 status / 连通测试契约，就不引入启停与诊断语义；页面不照搬 mcp 的网格/列表切换壳，而是针对「provider 窄列表 + model 卡片」这一具体形态定制交互。
6. **chat 选择接入是低风险增强**：`/models` 是现成登录用户接口，接入只是替换占位数据源并联动 `model` 参数；改动集中在 `input-configure-area.tsx` 与对应 spec 契约。

## 正面后果

- 超管获得「提供方 + 模型」一体化管理：配置 api_key → 建提供方 → 挂模型 → 设全局默认兜底，全流程可视化，模型发放闭环完成。
- 普通用户从静态占位模型选择切到超管配置的真实可选模型，且全程无需理解 / 填写 provider 与 api_key，心智负担显著下降。
- 数据层与 openapi `Provider` / `Model` / `ModelOption` 等镜像，后续字段变更只改 schema。
- 为「超管管理、普通用户消费」这一类平台级资源管理提供可复制的范式（管理页 + 消费端精简列表一体）。

## 负面后果与缓解

- **api_key 敏感管理**：创建 / 更新提供方时前端会经手 api-key 明文。→ 缓解：后端 RSA 加密落库（openapi 职责），响应不含明文；前端 Modal 表单仅在创建 / 更新重加密时出现，编辑回显留空表示不变更密钥。
- **chat 选择接入扩大范围**：→ 缓解：改动点集中在选择控件与 model 参数联动，其余配置（MCP / Skill / Agent）仍保持占位，不影响 chat 主链路；spec/f-ai-chat.md 契约同步小幅更新。
- **删除提供方受模型约束**：删除需先处理其下模型（后端事务）。→ 缓解：删除确认弹窗明示「该提供方仍有关联模型」提示，由用户先删/迁模型再删提供方。
- **仅 super_admin 可见**：「模型管理」对普通用户 / 租户管理员不可见。→ 缓解：正是后端语义；被降权后重新拉取 `/auth/current` 刷新入口。

## 修订记录

| 日期 | 变更摘要 |
|------|----------|
| 2026-08-27 | 初次建档（Accepted）：super_admin 专属「模型管理」单页（`pages/model`），单页左右布局——左 40% Provider 窄列表 + 右 60% Model 网格卡片（选中 Provider 联动展示其模型）；Provider/Model 独立 schemas/apis/services CRUD + 设全局默认兜底；`RequireRole(['super_admin'])` + 菜单 roles + 403 三重兜底；「不支持 BYOK」落到 chat 模型选择从静态占位切换为 `/models` 真实精简列表，无个人 key 入口 |