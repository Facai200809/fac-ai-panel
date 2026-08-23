# 步骤 5：测试 / 契约 / 全量验证

> 文件：`src/test/integration/skill-service.test.ts`、`src/test/unit/skill-page.test.tsx`、`spec/skill.md`、`.agents/pipeline.config.yaml`
> 依赖：[步骤 1-4](./01-schemas.md)

---

## 目标

补齐测试、登记行为契约并跑通全量自检：`skillService` 编排测试、`SkillPage` 渲染/交互测试、`spec/skill.md` 契约与 pipeline `spec_mapping` 同步、`selfcheck` + `tsc -b` + `vitest run` 全绿。步骤 01-04 已完成且 `tsc -b` 通过，本步骤为收尾。

---

## 模块结构

```
src/test/
├── integration/
│   └── skill-service.test.ts   [待办] mock apis/skill，验证 skillService 透传
└── component/
    └── skill/
        └── skill-page.test.tsx [待办] mock services/skill，验证页面列表/详情/删除/空态
spec/
└── skill.md                    [待办] Skill 管理行为契约
.agents/pipeline.config.yaml    [待办] 追加 skill 领域 spec_mapping
```

---

## 核心定义

```ts
// skill-service.test.ts（对齐 mcp-service.test，位于 src/test/integration/）
// - mock '@/apis/skill'，断言 skillService.list/getById/remove 转发到 skillApi 同签名方法

// skill-page.test.tsx（对齐 mcp-page.test，位于 src/test/component/skill/）
// - mock '@/services/skill'，渲染 SkillPage
// - 断言：首屏调 list 渲染网格卡片（name/trust/version）；切换列表态渲染 Table；
//   点击查看详情弹 Descriptions Modal；点击删除触发 Modal.confirm；空列表显示 FEmpty
```

`spec/skill.md` 契约要点：与 `schemas/skill.ts` 导出类型（`SkillApiDTO` 等）一一对应；记录「无 create/enable 端点、enabled 只读」语义。

---

## 调用关系

```
spec/skill.md ◄── contract_sync（selfcheck 依据 pipeline spec_mapping 判定）
pipeline.config.yaml.spec_mapping ──► src/schemas/skill.ts → spec/skill.md
                              ──► src/apis/skill.ts      → spec/skill.md
                              ──► src/services/skill.ts  → spec/skill.md
                              ──► src/pages/skill/       → spec/skill.md
```

---

## 设计要点

1. **测试归口 `src/test/`**：遵循 `test-rule.md`（component 页面 / integration 服务分层），不散落 `__tests__`。
2. **分页与防御逻辑随 apis 覆盖**：集成层面验证 `list` 对非数组 `items` 的降级（对齐 mcp-service.test）。
3. **契约映射补齐**：参照 mcp 的 `spec_mapping` 段，为 skill 的 schemas/apis/services/pages 各加一行映射到 `spec/skill.md`，供 `contract_sync` 自检与自动修补。
4. **全量验证命令**：`npx tsc -b && npx vitest run && python .agents/skills/facai-selfcheck/scripts/selfcheck.py`——编译、vitest 全量测试、自检（依赖红线 / 契约同步 / 领域规则）三项全绿为完成标准。