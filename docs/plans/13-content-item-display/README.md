# 计划 13：内容项聚合与展示口径落地

> 依据决策：[ADR-016 内容项聚合与展示口径](../../decisions/016-content-item-aggregation-and-display.md)
> 范围：把 ADR-016 的 4 项决策落到代码——**不折叠（保持现状，无代码改动）**、工具调用 args 归一化与聚合、artifact 粒度两通道统一、工具卡展示 args + result。

## 目标

让 chat 消息区的「工具调用」在两条通道（历史适配 / 运行时流式）上都稳定聚合为**一个** `tool_call` 内容项（`name` + `args` + `result`），并把这三种要素真正渲染出来；同时把 `artifact` 的聚合粒度在两条通道上对齐为「每条消息一项、按 `path` 合并」。

**验证命令**：

```bash
npx tsc -b
npx vitest run
/Users/worker/.workbuddy/binaries/python/envs/default/bin/python \
  .workbuddy/skills/facai-selfcheck/scripts/selfcheck.py --fast
```

## 架构总览

```
decisions/016-content-item-aggregation-and-display.md     ← 决策依据（已完成）
docs/plans/13-content-item-display/                       ← 本计划

src/
├── schemas/
│   └── agent.ts                       [步骤1] 新增 ToolCallArgsPayload + subscriber 方法
├── services/
│   └── chat-agent.ts                  [步骤2] TOOL_CALL_END args 归一化 + TOOL_CALL_ARGS 分支
├── components/f-ai-chat/
│   ├── ag-ui-adapter.ts               [步骤3] 新增 resolveToolCallArgs（END 优先 / delta 兜底）
│   ├── use-ag-ui-chat.ts              [步骤4] args delta 缓冲 + 新增 handler + 终态清理
│   └── renderers/
│       └── tool-call-renderer.tsx     [步骤5] 展示 args + result（默认折叠）
└── pages/chat/
    └── adapt-messages.ts              [步骤6] artifact 按 path 合并进一项

src/test/                              [步骤7] 用例补齐
spec/chat.md · spec/f-ai-chat.md       [步骤7] 行为契约同步
```

## 步骤索引

| 步骤 | 文件 | 内容摘要 | 依赖 |
|------|------|----------|------|
| 1 | [01-schemas-agent-args.md](./01-schemas-agent-args.md) | `schemas/agent.ts` 增 `ToolCallArgsPayload` 与 `onToolCallArgsEvent` | — |
| 2 | [02-transport-args-normalize.md](./02-transport-args-normalize.md) | `services/chat-agent.ts` args 归一化 + `TOOL_CALL_ARGS` 分发 | 步骤 1 |
| 3 | [03-adapter-resolve-args.md](./03-adapter-resolve-args.md) | `ag-ui-adapter.ts` 增 `resolveToolCallArgs` 纯函数 | — |
| 4 | [04-hook-args-fallback.md](./04-hook-args-fallback.md) | `use-ag-ui-chat.ts` delta 缓冲 + 兜底 + 清理 | 步骤 1、3 |
| 5 | [05-renderer-tool-detail.md](./05-renderer-tool-detail.md) | `tool-call-renderer.tsx` 展示入参 / 结果 | — |
| 6 | [06-adapt-artifact-merge.md](./06-adapt-artifact-merge.md) | `adapt-messages.ts` artifact 按 path 合并 | — |
| 7 | [07-tests-and-contract.md](./07-tests-and-contract.md) | 测试补齐 + `spec/` 契约同步 + 自检 | 步骤 2、4、5、6 |

## 依赖关系图

```
       ┌─ 步骤1 (schemas) ──► 步骤2 (transport)
       │                        │
       │                        ▼
       │                     步骤4 (hook 兜底) ──┐
       └─ 步骤3 (adapter) ─────┘                  │
                                                 ├──► 步骤7 (测试+契约+自检)
       步骤5 (renderer)  ────────────────────────┤
       步骤6 (artifact 粒度) ────────────────────┘

可并行：步骤 1/3/5/6 互不依赖；步骤 2 依赖 1；步骤 4 依赖 1、3。
```

## 约定（继承自项目规则）

- **依赖方向**：`schemas`（叶子）← `services` ← `components/f-ai-chat`；本计划不新增反向依赖。`components/` 仍**禁止** import services / stores / pages / router。
- **import 风格**：跨模块用 `@/` 别名；模块内用相对路径；纯类型用 `import type`。
- **命名**：类型 / 接口 / 组件 `PascalCase`；变量 / 函数 `camelCase`；文件夹与文件名 kebab-case。
- **组件写法**：`React.FC` + 独立 `{组件名}Props` interface + `export default`（本计划顺带修正 `tool-call-renderer.tsx` 现有的内联 props 写法）。
- **红线**：禁 `as unknown as` / `as any` / `@ts-ignore`；生产代码禁 `console.*`；样式用 `var(--semi-color-*)` 等 Semi token，禁硬编码 hex。
- **组件优先**：工具详情用 Semi `Collapse` + `Typography`，与 `ReasoningRenderer` 的既有形态保持一致，不手写折叠零件。
- **注释语言**：中文，说明「为什么」。

## 本次不改动

- **不做折叠**（ADR-016 决策 1）：消息级折叠 / 按类型隐藏一律不实现。
- **两通道 content 顺序口径**（ADR-016「遗留问题」）：历史保留后端原序、流式按类型排序的不一致，另立 ADR 决策，本计划不碰。
