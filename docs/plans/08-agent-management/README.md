# Agent 管理页接入实现计划

## 目标

将 agent 定义自身管理（`/agent/*`）接入前端数据层与页面，形成完整 CRUD 闭环。沿用 ADR-003 数据层约定与 MCP / Skill 页（ADR-007/008）的页面与布局范式。
验证命令：`npx tsc -b && npx vitest run`。

## 架构总览

```
src/
├── schemas/agent-management.ts   ← 新增：AgentApiDTO / CreateAgentRequest / UpdateAgentRequest（叶子）
├── apis/agent.ts                 ← 新增：list/getById/create/update/remove 路径声明（→ schemas）
├── services/agent.ts             ← 新增：透传编排（→ apis, schemas）
├── pages/agent/index.tsx         ← 完善：双视图 + 新增/编辑 Modal+Form + 详情 + 删除（→ components/services/schemas）
├── test/
│   ├── integration/agent-service.test.ts        ← 新增（→ services/agent.ts）
│   └── component/agent/agent-page.test.tsx      ← 新增（→ pages/agent/index.tsx）
spec/agent.md                     ← 新增：agent 管理行为契约
.agents/pipeline.config.yaml      ← 同步 spec_mapping（agent 四源 → spec/agent.md）
```

## 步骤索引

| 步骤 | 文件 | 内容摘要 | 依赖 |
|------|------|----------|------|
| 01 | [01-schemas.md](./01-schemas.md) | `schemas/agent-management.ts`：`AgentApiDTO` / `CreateAgentRequest` / `UpdateAgentRequest` | 无 |
| 02 | [02-apis.md](./02-apis.md) | `apis/agent.ts`：`list` / `getById` / `create` / `update` / `remove` | 01 |
| 03 | [03-services.md](./03-services.md) | `services/agent.ts`：透传编排 | 02 |
| 04 | [04-page.md](./04-page.md) | `pages/agent/index.tsx`：双视图 + 新增/编辑 + 详情 + 删除 + 空态 | 03 |
| 05 | [05-tests-contract-verify.md](./05-tests-contract-verify.md) | 测试 + `spec/agent.md` 契约 + pipeline `spec_mapping` + 全量自检 | 01-04 |

## 依赖关系图

```
01-schemas ──► 02-apis ──► 03-services ──► 04-page
                                        │
05-tests-contract-verify ◄──────────────┘  （依赖 01-04 全部）
```

01-03 为线性串联，无并行。

## 约定

- **依赖方向**：`schemas`（叶子）← `apis` ← `services` ← `pages`；`pages → components/services/schemas`；**无 page→apis**。`schemas/agent-management.ts` 不 import 任何上层（含 Semi-UI）。
- **import 风格**：跨模块用 `@/` 别名（如 `@/schemas/agent-management`），禁止三层相对回溯。
- **命名**：管理 schema 放独立叶子文件 `agent-management.ts`（因 `schemas/agent.ts` 已被 AG-UI 传输表面契约占用，映射到 `spec/f-ai-chat.md`，见「设计要点」理由#1）。
- **注释语言**：中文；公开函数/类型带 JSDoc；文件头标注决策依据（ADR-009）。
- **错误处理**：透传 `throw new Error`（`apis/base.ts` 已规范化），页面 `catch → Toast.error`。
- **禁止**：`as any` / `as unknown as` / `@ts-ignore` / `console.log`。

## 边界

- **不含 mcp/skill 装配绑定/解绑**（openapi 无「已绑定查询」端点，见 ADR-009），留待后续。
- **不含独立启停端点**：agent 无 `/enable|disable`，启停经 `update.enabled` 提交。
- **租户筛选 Select**：仅外壳，本期不联动数据。