# 步骤 3：`ag-ui-adapter.ts` 新增入参优先级求解函数

> 文件：`src/components/f-ai-chat/ag-ui-adapter.ts`
> 依赖：无（可选与步骤 1、2 并行）

---

## 目标

把「END 携带的 args 与 delta 累积缓冲，谁说了算」这个优先级规则抽成一个**纯函数**，供 hook 调用并可独立单测。

---

## 模块结构

```
src/components/f-ai-chat/
└── ag-ui-adapter.ts     # 追加 1 个导出纯函数（既有函数不动）
```

---

## 核心定义

```ts
/**
 * 求解一次工具调用的最终入参（ADR-016 决策 2）。
 *
 * 优先级：
 * 1. END 携带的 args 非空 → 以它为权威（后端一次给全，最可靠）；
 * 2. 否则回退拼接的 delta 缓冲 → 尝试 JSON.parse，解析出对象才采用；
 * 3. 都不可用 → 空对象（与本次修复前的行为等价，不产生回归）。
 *
 * 该函数只在「求值」层面做兜底，不改变工具项的建项时机与幂等语义。
 */
function resolveToolCallArgs(
  argsFromEnd: Record<string, unknown> | undefined,
  deltaBuffer?: string,
): Record<string, unknown> {
  // …（实现见编码阶段）
}
```

导出清单新增：`resolveToolCallArgs`。

---

## 调用关系

```
use-ag-ui-chat.ts  onToolCallEndEvent
        │
        ├─ argsFromEnd  ← payload.toolCallArgs（已由步骤 2 归一化）
        ├─ deltaBuffer  ← toolArgsBuffersRef.get(toolCallId)
        ▼
  resolveToolCallArgs(argsFromEnd, deltaBuffer)
        │
        ▼
  upsertToolCall(message, { id, type:'tool_call', name, args })
```

---

## 设计要点

1. **抽成纯函数而不是写在 hook 里**：hook 已经 640 行且承担状态机职责，把「优先级 + 解析」这种无状态规则塞进去会让它更难测；`ag-ui-adapter.ts` 的定位就是「无状态结构转换」，归属正确。
2. **不新建文件**：`ag-ui-adapter.ts` 已有 `safeParseJson` 同类的 JSON 解析语汇，就近复用其风格（`try/catch` → `undefined`），避免第二套解析习惯。
3. **`deltaBuffer` 不参与「非对象」判断**：缓冲永远是字符串，形态收窄已在步骤 2 完成，此处只判断「能不能解析成对象」。
4. **空对象判定用 `Object.keys(...).length > 0`**：与既有 `upsertToolCall` 中「新 args 为空 → 保留旧 args」的判定口径保持一致，避免出现两套「空」的定义。
5. **不删 `mergeSyncedChats` 的既有语义**：本函数只影响流式阶段的 args 取值；终态历史刷新仍以历史通道对象整体替换 content，args 最终以历史为准（这一点在 ADR-016 已记录）。
