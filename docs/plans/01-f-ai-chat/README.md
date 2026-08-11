# 实现计划：f-ai-chat 封装组件

## 目标

把 Semi-UI Ai 组件（`AIChatDialogue` / `AIChatInput`）与 `@ag-ui/client` 协议桥接为「配置必要参数即可开箱即用」的对话组件 `FAiChat`，v1 简陋版。

**验证命令**：`npx tsc -b && npx vitest run src/test/component/f-ai-chat`

## 决策依据

- [ADR-002 Semi-UI × ag-ui 深度封装组件](../../decisions/002-semi-agui-chat-wrapper.md)
- [spec/f-ai-chat.md 行为契约](../../spec/f-ai-chat.md)

## 架构总览

最终文件结构与职责：

```
src/components/f-ai-chat/
├── index.tsx                      # FAiChat 主组件——对外唯一入口，组装 hook + Semi 组件 + renderers
├── types.ts                       # 组件 props / 配置类型 / DEFAULT_ROLE_CONFIG 常量
├── ag-ui-adapter.ts               # 纯函数：ag-ui 事件参数 → Semi Message / ContentItem 结构
├── use-ag-ui-chat.ts              # 内部 hook：订阅 agent 事件，维护 chats/generating/runState，暴露 sendMessage/stop
└── renderers/                     # 自定义渲染子组件（简陋版，可被 props 覆盖）
    ├── tool-call-renderer.tsx     # 渲染 CustomToolCall（工具名/参数/结果）
    ├── reasoning-renderer.tsx     # 渲染 Reasoning 思考块
    └── step-renderer.tsx          # 渲染 STEP_* 步骤（AIChatDialogue.Step）
```

依赖关系（组件内部，全在 Layer 1 components）：

```
index.tsx
  ├── types.ts           ← props / 配置类型
  ├── use-ag-ui-chat.ts  ← 状态机 hook
  │     └── ag-ui-adapter.ts  ← 纯映射函数
  └── renderers/         ← 3 个子组件
        └── types.ts
```

## 步骤索引

| 步骤 | 文件 | 内容摘要 | 依赖 |
|------|------|----------|------|
| 01 | [01-types.md](./01-types.md) | `types.ts`：`FAiChatProps`、`AgUiRendererOverrides`、`AgUiChatRunState`、`DEFAULT_ROLE_CONFIG` | 无 |
| 02 | [02-ag-ui-adapter.md](./02-ag-ui-adapter.md) | `ag-ui-adapter.ts`：ag-ui 事件参数 → Semi `Message`/`ContentItem` 纯函数 | 01 |
| 03 | [03-renderers.md](./03-renderers.md) | `renderers/*`：工具调用 / 思考块 / 步骤 3 个简陋渲染组件 | 01（**可与 02 并行**） |
| 04 | [04-use-ag-ui-chat.md](./04-use-ag-ui-chat.md) | `use-ag-ui-chat.ts`：`AgentSubscriber` 状态机 hook | 01, 02 |
| 05 | [05-index.md](./05-index.md) | `index.tsx`：`FAiChat` 主组件，组装 hook + Semi + renderers + 透传 | 01, 02, 03, 04 |
| 06 | [06-test-verify.md](./06-test-verify.md) | 组件测试 + `tsc` 验收 | 01–05 |

## 依赖关系图

```
         ┌─────────┐
         │ 01 types │ ← 基础类型，所有步骤依赖
         └────┬─────┘
         ┌────┴────────────┐
         ▼                 ▼
  ┌──────────────┐  ┌──────────────┐
  │ 02 adapter   │  │ 03 renderers │  ← 可并行
  │ (纯函数)      │  │ (子组件)      │
  └──────┬───────┘  └──────┬───────┘
         │                 │
         ▼                 │
  ┌────────────────┐       │
  │ 04 hook        │       │
  │ (状态机)        │       │
  └──────┬─────────┘       │
         │                 │
         ▼                 ▼
  ┌────────────────────────────┐
  │ 05 index.tsx (FAiChat)     │ ← 汇聚点
  └────────────┬───────────────┘
               ▼
  ┌────────────────────────────┐
  │ 06 test + verify           │
  └────────────────────────────┘
```

## 约定（继承自 coding-rule.md）

- **依赖方向**：`f-ai-chat/` 仅依赖 `@douyinfe/semi-ui`、`@ag-ui/client`、`@/schemas`；禁止 import `services`/`stores`/`pages`/`router`。
- **对外可见面**：只经 `index.tsx` 导出 `FAiChat`（`export default`）+ 配置类型（`export`）；hook/adapter/renderers 为内部模块，不对其他模块暴露。
- **import 风格**：组件内部文件互引用用 `./`；跨模块用 `@/`。
- **类型导入**：纯类型用 `import type`。
- **命名**：组件 `PascalCase`（`FAiChat`）；hook/函数 `camelCase`（`useAgUiChat`）；常量 `UPPER_SNAKE_CASE`（`DEFAULT_ROLE_CONFIG`）；文件/目录 `kebab-case`。
- **FC 写法**：`React.FC<XxxProps>` + 独立 `interface` props + `export default`。
- **样式**：用 Semi 设计 token（`var(--semi-color-*)`），禁止硬编码 hex。
- **错误处理**：`throw new Error`；禁止 `as any`/`as unknown as`/`@ts-ignore`。
- **注释语言**：中文。

## 版本基线

- `@ag-ui/client@0.0.57`
- `@douyinfe/semi-ui@^2.102.0`
