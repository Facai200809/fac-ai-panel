# 步骤 5：测试 / 契约 / 全量验证

> 文件：`src/test/integration/agent-service.test.ts`、`src/test/component/agent/agent-page.test.tsx`、`spec/agent.md`、`.agents/pipeline.config.yaml`
> 依赖：[步骤 1-4](./01-schemas.md)

---

## 目标

补齐测试、登记行为契约并跑通全量自检：`agentService` 编排测试、`AgentPage` 渲染/交互测试、`spec/agent.md` 契约与 pipeline `spec_mapping` 同步、`selfcheck` + `tsc -b` + `vitest run` 全绿。步骤 01-04 已完成且 `tsc -b` 通过，本步骤为收尾。

---

## 模块结构

```
src/test/
├── integration/
│   └── agent-service.test.ts   [待办] mock apis/agent，验证 agentService 透传
└── component/
    └── agent/
        └── agent-page.test.tsx [待办] mock services/agent，验证页面列表/新增/编辑/详情/删除/空态
spec/
└── agent.md                    [待办] Agent 管理行为契约
.agents/pipeline.config.yaml    [待办] 追加 agent 领域 spec_mapping
```

---

## 核心定义

```ts
// agent-service.test.ts（对齐 mcp-service.test / skill-service.test，位于 src/test/integration/）
// - mock '@/apis/agent'，断言 agentService.list/getById/create/update/remove 转发到 agentApi 同签名方法
// - 可选：验证 list 对非数组 items 的降级（对齐 mcp-service.test 分页防御）

// agent-page.test.tsx（对齐 skill-page.test，位于 src/test/component/agent/）
// - mock '@/services/agent'，渲染 AgentPage
// - 断言：首屏调 list 渲染网格卡片（name/model）；切换列表态渲染 Table；
//   点击新增打开 Form、填写并提交调 create；点击编辑回填并提交调 update；
//   点启用开关触发 update；点击查看详情弹 Descriptions；点击删除触发 Modal.confirm；
//   空列表显示 FEmpty
```

`spec/agent.md` 契约要点：与 `schemas/agent-management.ts` 导出类型（`AgentApiDTO` / `CreateAgentRequest` / `UpdateAgentRequest`）一一对应；记录「含 create/update、enabled 经 update 启停、不含装配绑定」语义（对齐 ADR-009 §1/§2，模型参考 `spec/skill.md` / `spec/mcp.md`）。

---

## 调用关系

```
spec/agent.md ◄── contract_sync（selfcheck 依据 pipeline spec_mapping 判定）
pipeline.config.yaml.spec_mapping ──► src/schemas/agent-management.ts → spec/agent.md
                              ──► src/apis/agent.ts                  → spec/agent.md
                              ──► src/services/agent.ts              → spec/agent.md
                              ──► src/pages/agent/                   → spec/agent.md
```

---

## 设计要点

1. **测试归口 `src/test/`**：遵循 `test-rule.md`（component 页面 / integration 服务分层），不散落 `__tests__`；命名 `agent-service.test.ts` / `agent-page.test.tsx`（对齐 skill/mcp）。
2. **分页与防御逻辑随 apis 覆盖**：集成层面验证 `list` 对非数组 `items` 的降级（对齐 mcp-service.test）；agent 新增/编辑/启停路径在页面测试覆盖。
3. **契约映射补齐**：参照 skill 的 `spec_mapping` 段，为 agent 的 `schemas/agent-management.ts` / `apis/agent.ts` / `services/agent.ts` / `pages/agent/` 各加一行映射到 `spec/agent.md`，供 `contract_sync` 自检与自动修补。注意主 source 用 `schemas/agent-management.ts`，**不得使用 `schemas/agent.ts`**（后者已映射到 `spec/f-ai-chat.md`，冲突会使 contract 同步检查误判）。
4. **全量验证命令**：
   ```bash
   npx tsc -b && npx vitest run && python .agents/skills/facai-selfcheck/scripts/selfcheck.py
   ```
   编译、vitest 全量测试、自检（依赖红线 / 契约同步 / 领域规则）三项全绿为完成标准。
```