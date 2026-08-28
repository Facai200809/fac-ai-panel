# 实现计划：LLM 模型管理（ADR-011）

> 依据：[ADR-011](./../../../decisions/011-llm-model-management.md)、`docs/external/openapi.yaml`（`/llm/*` 与 `/models`）

## 目标

新增 super_admin 专属「模型管理」单页（`pages/model`）：单页左右布局——左 40% Provider 窄列表 + 右 60% Model 网格卡片（选中 Provider 联动展示其模型），覆盖 Provider / Model 完整 CRUD 与「设全局默认兜底」；并顺带将 chat 输入框的模型选择从静态占位切到后端 `/models` 真实精简列表（落实「不支持 BYOK」）。

验证命令：

```bash
npx tsc -b                 # 类型检查
npx vitest run             # 单测/组件/集成
python .agents/skills/facai-selfcheck/scripts/selfcheck.py --fast   # 约定自检
```

## 架构总览

```
src/
├── schemas/
│   ├── provider.ts        ← 新增：ProviderApiDTO / Create|UpdateProviderRequest（snake_case 直连 /llm/*）
│   ├── model.ts           ← 新增：ModelApiDTO / Create|UpdateModelRequest
│   └── common.ts          ← 已有：PaginatedResult<T>（复用）
├── apis/
│   ├── provider.ts        ← 新增：/llm/providers CRUD → /api 代理
│   ├── model.ts           ← 新增：/llm/models CRUD + setDefault + /models listOptions
│   └── base.ts            ← 已有：http 实例 + 错误规范化（复用）
├── services/
│   ├── provider.ts        ← 新增：透传 apis/provider（无状态）
│   ├── model.ts           ← 新增：透传 apis/model + listOptions→Select 选项转换
│   └── chat.ts            ← 已有：DEFAULT_MODEL 兜底逻辑调整
├── pages/
│   ├── model/             ← 新增：模型管理页（左 Provider sidebar + 右 Model 网格）
│   │   ├── index.tsx
│   │   └── index.module.less
│   ├── layout/menu.tsx    ← 修改：PAGE_ITEMS 增「模型管理」(super_admin)
│   └── chat/index.tsx     ← 修改：挂载时拉 /models，经 FAiChat props 注入模型选项
├── components/
│   └── f-ai-chat/
│       ├── types.ts       ← 修改：FAiChatProps 增 modelOptions（数据由 pages 注入，规避 components→services 红线）
│       ├── input-configure-area.tsx ← 修改：模型控件改用注入的真实选项，去掉静态占位 gpt-4o/claude-3.5
│       └── index.tsx      ← 修改：renderConfigureArea 下传 modelOptions
├── router/routes.tsx      ← 修改：/model 路由包 RequireRole(['super_admin'])
└── test/
    ├── component/model/model-page.test.tsx        ← 新增
    ├── integration/provider-service.test.ts       ← 新增
    ├── integration/model-service.test.ts          ← 新增
    └── component/f-ai-chat/input-configure-area.test.tsx ← 修改：断言真实模型选项
```

## 步骤索引

| 步骤 | 文件 | 内容摘要 | 依赖 |
|------|------|----------|------|
| 1 | [01-schemas](./01-schemas.md) | `schemas/provider.ts` + `schemas/model.ts` | — |
| 2 | [02-apis](./02-apis.md) | `apis/provider.ts` + `apis/model.ts` | 步骤 1 |
| 3 | [03-services](./03-services.md) | `services/provider.ts` + `services/model.ts` + `services/chat.ts` 增 `createAgent.model` 选项（闭包注入，覆盖 DEFAULT_MODEL） | 步骤 2 |
| 4 | [04-page](./04-page.md) | `pages/model/` 单页左右布局（Provider sidebar + Model 网格卡片） | 步骤 3 |
| 5 | [05-router-menu](./05-router-menu.md) | `router/routes.tsx` `/model` + `layout/menu.tsx` 菜单 + `RequireRole` | 步骤 4 |
| 6 | [06-chat-model-select](./06-chat-model-select.md) | chat 模型选择接入 `/models` 真实列表（f-ai-chat props 注入最大） | 步骤 3 |
| 7 | [07-tests-contract](./07-tests-contract.md) | 测试补全 + spec/f-ai-chat.md 契约同步 + 全量自检 | 步骤 4-6 |

## 依赖关系图

```
01-schemas ──► 02-apis ──► 03-services ──┬──► 04-page ──► 05-router-menu
                                         └──► 06-chat-model-select
                                                    │
                                         ──── 07-tests-contract ◄────
```

`04` 与 `06` 相互独立，可并行；`07` 收口全部。

## 约定

- **依赖方向**：`schemas` → `apis` → `services` → `pages`；`components/f-ai-chat` 依赖 `schemas` 与 Semi-UI，禁止 import `services`/`stores`（模型数据由 pages 经 props 注入）。论文引用 coding-rule.md 依赖矩阵。
- **import**：跨模块用 `@/` 别名；纯类型用 `import type`。
- **命名**：类型 `PascalCase`、文件 kebab-case、目录 `model/`、less 选择器 kebab-case（`camelCase` 访问）。
- **snake_case 直连**：字段名与 openapi 一致（`model_name`/`provider_id`/`base_url`），不做 camel 映射。
- **ID 一律字符串**：雪花 ID 十进制字符串，禁止 `Number(id)`。
- **注释中文**：说明「为什么」。
- **组件复用铁律**：Semi-UI 优先，优先复用 `FStatusTag`/`FEmpty`/布局 mixin 与 mcp 网格卡片样式。