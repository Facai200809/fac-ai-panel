# 07-skill-management 实现计划

> 依据 [ADR-008（Skill 自己的管理接入）](../../decisions/008-skill-management.md)、docs/external/openapi.yaml（`/skill/list`、`/skill/{id}` GET/DELETE）
>
> 范围：本期**聚焦 skill 自身查询与管理**（分页列表 / 详情 / 删除）。**无新增 / 无启停**（openapi 无 skill create/enable 端点，skill 由文件系统导入）；**不做 agent-skill 绑定**（`/agent/{id}/skill/{skill_id}` 划归 agent 管理域，另建 ADR，用户已确认）。

## 目标

把 skill 管理接入前端数据层与页面：新增 `schemas/skill.ts`（`SkillApiDTO`）、`apis/skill.ts`（list / getById / remove）、`services/skill.ts` 编排层，并完善 `pages/skill/index.tsx`（网格/列表双视图、`FEmpty` 空态、详情 Modal、删除二次确认）。沿用 ADR-003 数据层约定（snake_case 直连、`PaginatedResult` 分页、`/api` proxy、JWT）与 ADR-007 的 MCP 页实现/布局，无新增依赖。

验证命令：

```bash
npx tsc -b && npx vitest run && python .agents/skills/facai-selfcheck/scripts/selfcheck.py
```

## 架构总览

最终文件结构（步骤 01-04 已实现并 `tsc -b` 通过；步骤 05 为待办测试/契约）：

```
src/
├── schemas/
│   ├── skill.ts                          [新增] SkillApiDTO / SkillSource / SkillTrust（纯叶子，仅引用 schemas/common）
│   └── common.ts                         [不用改] PaginatedResult 已存在，直接复用
├── apis/
│   └── skill.ts                          [新增] list / getById / remove（axios，后端裸返回，无 create/enable）
├── services/
│   └── skill.ts                          [新增] skillService 编排层（pages 不直接依赖 apis，见架构红线）
├── pages/skill/
│   ├── index.tsx                         [改造] 网格/列表双视图 + 详情 Modal + 删除确认 + FEmpty 空态 + 分页
│   └── index.module.less                 [新增] 网格卡片/列表布局样式（kebab-case，复用 mixin + Semi 设计 token）
└── test/
    ├── integration/
    │   └── skill-service.test.ts         [待办] 编排层测试（mock apis/skill）
    └── component/
        └── skill/
            └── skill-page.test.tsx       [待办] 页面渲染 / 交互测试（mock services/skill）
spec/
└── skill.md                              [待办] Skill 管理行为契约
```

> 与 ADR-008 决策 §2 的差异：决策只列了 schemas + apis + pages。因 `coding-rule.md`【依赖方向红线】规定 **`pages` 禁止直接 `import apis`**（合法依赖仅 `pages → components/services/stores/schemas`，见 `ARCHITECTURE.md` 白名单），故**补充 `services/skill.ts` 编排层**作为 pages 的调用面。该补充不改变决策方向，仅补齐架构合规的中间层（对齐 mcp/auth/chat 既有 `services/*.ts` 模式，同 06 计划的做法）。已按此实现。

## 步骤索引

| 步骤 | 文件 | 内容摘要 | 依赖 |
|------|------|----------|------|
| 01 | [01-schemas.md](./01-schemas.md) | `schemas/skill.ts`：SkillApiDTO / SkillSource / SkillTrust 枚举类型 | 无 |
| 02 | [02-apis.md](./02-apis.md) | `apis/skill.ts`：list / getById / remove 路径与函数签名，`PaginatedResult` 分页守卫 | 01 |
| 03 | [03-services.md](./03-services.md) | `services/skill.ts`：skillService 编排（透传 + 无状态） | 02 |
| 04 | [04-page.md](./04-page.md) | `pages/skill/index.tsx` + `index.module.less`：网格/列表 / 详情 Modal / 删除确认 / 空态 | 01、03 |
| 05 | [05-tests-contract-verify.md](./05-tests-contract-verify.md) | 测试（integration 服务 + component 页面）、`spec/skill.md` 契约 + pipeline spec_mapping 同步、全量自检 | 01-04 |

## 依赖关系图

```
   01 (schemas/skill)
      │
      ▼
   02 (apis/skill)
      │
      ▼
   03 (services/skill)
      │
      ▼
   04 (pages/skill) ◄── 01（schemas 类型）
      │
      ▼
   05 (tests + spec + verify) ◄── 01-04
```

- **严格串行**：01→02→03→04→05，每层只依赖低一层，无并行分支。
- **05 汇聚点**：测试依赖 01-04；`spec/skill.md` 与 pipeline `spec_mapping` 在最后同步（facai-contract 语义）。

## 约定

继承 `coding-rule.md` 与 `domain-extra-rule.md`：

- 依赖方向：schemas 叶子零业务依赖；apis → schemas；services → apis/schemas；pages → services/schemas（**禁 pages → apis**）；components 纯展示、数据由 pages 注入
- import：跨模块 `@/`，同模块 `./`；纯类型用 `import type`
- 命名：PascalCase 类型 / camelCase 变量 / UPPER_SNAKE_CASE 常量 / kebab-case 文件名与 less 选择器（`css.modules.localsConvention: "camelCase"` 自动映射，tsx 用 `styles.gridCard` 等）
- 注释中文，说「为什么」；禁止 `as any` / `as unknown as` / `@ts-ignore`；禁 console.log
- 错误：apis 拦截器统一规范化 HTTP 错误，services/pages 不重复 try-catch 网络错误
- Semi-UI 组件优先 + 设计 token（`var(--semi-color-*)`），不散落硬编码颜色
- skill `id` 统一 `string`（openapi 声明 int64，但项目既有约定统一为雪花 ID 十进制字符串，ADR-008 理由#4）
- **skill 无 create/enable 端点**——`SkillApiDTO.enabled` 仅只读展示（Tag），不提供「新增/启停」假交互

## 已知边界（本计划不覆盖）

- **agent-skill 绑定/解绑**（`/agent/{id}/skill/{skill_id}`）不做，划归 agent 管理域 ADR
- **新增 skill** 不做：openapi 无 create 端点，skill 由后端从文件系统导入，插入点不在 API
- **启停 skill** 不做：openapi 无 enable/disable 端点
- 租户筛选 Select 本期保留外壳，不联动数据（`/skill/list` 无按租户过滤出参，登录态暂缺租户上下文）
- 页码「加载更多 / 无限滚动」不实现，仅首屏首页