# 计划 14：内容项展示顺序统一为执行叙事序

> 依据决策：[ADR-017 内容项展示顺序统一为执行叙事序](../../decisions/017-content-item-natural-order.md)
> 范围：删除运行时流式通道的按类型排序，使两条通道（历史适配 / 运行时流式）的内容项顺序统一为**自然序**。

## 目标

在「不做折叠、不做分组聚合」的前提下，让助手消息的 `content` 按**实际执行顺序**呈现：思考 → 工具调用 / 问答卡 → 正文文本**交替穿插**，而不是把 `reasoning` / `tool_call` 全部上提到消息顶部。

- 运行时流式通道：顺序 = **事件到达顺序**；
- 历史适配通道：顺序 = **后端块顺序**（现状不变，实测已是自然序）。

**验证命令**：

```bash
npx tsc -b
npx vitest run
/Users/worker/.workbuddy/binaries/python/envs/default/bin/python \
  .workbuddy/skills/facai-selfcheck/scripts/selfcheck.py --fast
```

## 架构总览

```
decisions/017-content-item-natural-order.md     ← 决策依据（已完成）
docs/plans/14-content-item-natural-order/       ← 本计划

src/
└── components/f-ai-chat/
    ├── ag-ui-adapter.ts              [步骤1] 删除 CONTENT_ITEM_ORDER / sortContentItems / withSortedContent
    └── use-ag-ui-chat.ts             [步骤1] 移除 5 处 withSortedContent 包装

src/test/component/f-ai-chat/
    └── ag-ui-adapter.test.ts         [步骤2] 排序用例 → 顺序保持用例

spec/chat.md · spec/f-ai-chat.md       [步骤2] 行为契约同步（顺序口径）
```

## 步骤索引

| 步骤 | 文件 | 内容摘要 | 依赖 |
|------|------|----------|------|
| 1 | [01-drop-type-sort.md](./01-drop-type-sort.md) | `ag-ui-adapter.ts` 删除排序原语；`use-ag-ui-chat.ts` 移除包装；同步注释 | — |
| 2 | [02-tests-and-contract.md](./02-tests-and-contract.md) | 排序单测改写为「顺序保持」；`spec/` 两处契约同步；自检 | 步骤 1 |

## 依赖关系图

```
步骤1 (删除排序) ──► 步骤2 (测试 + 契约 + 自检)
```

## 约定（继承自项目规则）

- **依赖方向**：本计划只触碰 `components/f-ai-chat`（L1）内部，不新增任何跨层依赖。
- **删除而非保留**：排序函数不再导出、不留死代码（ADR-017 理由 5）。
- **注释语言**：中文，说明「为什么」——原注释中「经 `withSortedContent` 保持展示顺序」一类表述必须一并修正，避免注释与代码再次漂移。
- **红线**：禁 `as unknown as` / `as any` / `@ts-ignore`；生产代码禁 `console.*`。

## 本次不改动

- **不改 ADR-016 的任何决策**：不折叠、工具聚合与 args 归一化、artifact 粒度「每条消息至多一项」、工具卡展示 args + result 全部保持。
- **`reasoning-renderer.tsx`**：`count` 已无人写入（恒为 1）导致标题显示「思考过程 (1)」，属去聚合改动的遗留，**不在本计划范围**。
