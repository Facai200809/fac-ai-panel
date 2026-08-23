# 06-mcp-management 实现计划

> 依据 [ADR-007（MCP server 管理接入）](../../decisions/007-mcp-management.md)、docs/external/openapi.yaml（`/mcp/create`、`/mcp/list`、`/mcp/{id}` GET/DELETE）
>
> 范围：本期**聚焦 MCP server 自身管理**（注册 / 分页列表 / 详情 / 删除），**不做 agent-mcp 绑定**（`/agent/{id}/mcp/{server_id}` 划归 agent 管理域，另建 ADR，用户已确认）。

## 目标

把 MCP server 管理接入前端数据层与页面：新增 `schemas/mcp.ts`（`McpApiDTO` / `CreateMcpRequest`）、`apis/mcp.ts`（create / list / getById / remove）、`services/mcp.ts` 编排层，并完善 `pages/mcp/index.tsx`（列表 Table、新增 Modal 表单、删除二次确认、status/last_error 展示、创建失败错误反馈）。全部沿用 ADR-003 数据层约定（snake_case 直连、`PaginatedResult` 分页、`/api` proxy、JWT），无新增依赖。

验证命令：

```bash
npx tsc -b && npx vitest run && python .agents/skills/facai-selfcheck/scripts/selfcheck.py
```

## 架构总览

最终文件结构（新增 + 改造）：

```
src/
├── schemas/
│   ├── mcp.ts                            [新增] McpApiDTO / CreateMcpRequest / McpTransport / McpAuthType / McpStatus（纯叶子，仅引用 schemas/common）
│   └── common.ts                         [不用改] PaginatedResult 已存在，直接复用
├── apis/
│   └── mcp.ts                            [新增] create / list / getById / remove（axios，后端裸返回）
├── services/
│   └── mcp.ts                            [新增] mcpService 编排层（pages 不直接依赖 apis，见架构红线）
├── pages/mcp/
│   ├── index.tsx                         [改造] 列表 Table + 新增 Modal + 删除确认 + status/last_error + 错误反馈
│   └── index.module.less                 [改造] 补充表格/弹窗布局样式（kebab-case，复用 mixin）
└── test/
    ├── integration/
    │   └── mcp-service.test.ts           [新增] 编排层测试（mock apis/mcp）
    └── unit/
        └── mcp-page.test.tsx             [新增] 页面渲染 / 交互测试（mock services/mcp）
spec/
└── mcp.md                                [新增] MCP 管理行为契约
```

> 与 ADR-007 决策 §2 的差异：决策只列了 schemas + apis + pages。因 `coding-rule.md` λ【依赖方向红线】规定 **`pages` 禁止直接 `import apis`**（合法依赖仅 `pages → components/services/stores/schemas`，见 `ARCHITECTURE.md` 白名单），故**补充 `services/mcp.ts` 编排层**作为 pages 的调用面。该补充不改变决策方向，仅补齐架构合规的中间层（对齐 auth/chat 既有 `services/*.ts` 模式）。

## 步骤索引

| 步骤 | 文件 | 内容摘要 | 依赖 |
|------|------|----------|------|
| 01 | [01-schemas.md](./01-schemas.md) | `schemas/mcp.ts`：McpApiDTO / CreateMcpRequest / 枚举类型；pipeline.config.yaml spec_mapping 暂不配（见步骤05） | 无 |
| 02 | [02-apis.md](./02-apis.md) | `apis/mcp.ts`：create / list / getById / remove 路径与函数签名，`PaginatedResult` 分页守卫 | 01 |
| 03 | [03-services.md](./03-services.md) | `services/mcp.ts`：mcpService 编排（透传 + 无状态） | 02 |
| 04 | [04-page.md](./04-page.md) | `pages/mcp/index.tsx` + `index.module.less`：列表 Table / 新增 Modal / 删除确认 / 状态渲染 | 01、03 |
| 05 | [05-tests-contract-verify.md](./05-tests-contract-verify.md) | 测试（integration + unit 页面）、`spec/mcp.md` 契约 + pipeline spec_mapping 同步、全量自检 | 01-04 |

## 依赖关系图

```
   01 (schemas/mcp)
      │
      ▼
   02 (apis/mcp)
      │
      ▼
   03 (services/mcp)
      │
      ▼
   04 (pages/mcp) ◄── 01（schemas 类型）
      │
      ▼
   05 (tests + spec + verify) ◄── 01-04
```

- **严格串行**：01→02→03→04→05，每层只依赖低一层，无并行分支。
- **05 汇聚点**：测试依赖 01-04；`spec/mcp.md` 与 pipeline `spec_mapping` 在最后同步（facai-contract 语义）。

## 约定

继承 `coding-rule.md` 与 `domain-extra-rule.md`：

- 依赖方向：schemas 叶子零业务依赖；apis → schemas；services → apis/schemas；pages → services/schemas（**禁 pages → apis**）；components 纯展示、数据由 pages 注入
- import：跨模块 `@/`，同模块 `./`；纯类型用 `import type`
- 命名：PascalCase 类型 / camelCase 变量 / UPPER_SNAKE_CASE 常量 / kebab-case 文件名与 less 选择器
- 注释中文，说「为什么」；禁止 `as any` / `as unknown as` / `@ts-ignore`；禁 console.log
- 错误：apis 拦截器统一规范化 HTTP 错误，services/pages 不重复 try-catch 网络错误
- Semi-UI 组件优先 + 设计 token；MCP ID 统一 `string`（雪花 ID 十进制字符串，对齐既有 conversation/message 约定）
- `McpApiDTO` **不含 `auth_secret`**——创建时提交密钥、回显永不带密钥（后端安全契约）

## 已知边界（本计划不覆盖）

- **agent-mcp 绑定/解绑**（`/agent/{id}/mcp/{server_id}`）不做，划归 agent 管理 ADR
- 租户筛选 Select 本期保留外壳，不联动数据（`/mcp/list` 无按租户过滤出参，登录态暂缺租户上下文）
- 列表视图切换（网格/列表）保留外壳，本期以 Semi `Table` 列表态为主
- 页码「加载更多 / 无限滚动」不实现，仅首屏首页