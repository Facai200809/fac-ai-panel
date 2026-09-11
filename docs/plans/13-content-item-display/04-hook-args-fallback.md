# 步骤 4：hook 接入入参增量缓冲与兜底

> 文件：`src/components/f-ai-chat/use-ag-ui-chat.ts`
> 依赖：[步骤 1](./01-schemas-agent-args.md)（payload 类型）、[步骤 3](./03-adapter-resolve-args.md)（`resolveToolCallArgs`）

---

## 目标

在流式状态机里累积 `TOOL_CALL_ARGS` 的 delta，并在 `TOOL_CALL_END` 时按优先级求解最终 `args`，使工具项在流式阶段就带齐入参。

---

## 模块结构

```
src/components/f-ai-chat/
└── use-ag-ui-chat.ts    # 追加 1 个 ref + 1 个 subscriber handler + 改造 1 处 + 清理 1 处
```

---

## 核心定义

```ts
// ── 状态（run 级，与 textBuffersRef / reasoningBuffersRef 同级）──
/** 工具入参 delta 缓冲（toolCallId → 累计 JSON 片段）；仅作 END 未带 args 时的兜底 */
const toolArgsBuffersRef = useRef<Map<string, string>>(new Map());

// ── subscriber 新增 ──
/**
 * 工具入参增量：只累积进缓冲，不即时写入 chats。
 * 理由：半截 JSON 无法渲染，工具项只在 TOOL_CALL_END 落一次 args（避免中途出现残缺入参）。
 */
onToolCallArgsEvent({ toolCallId, delta }) {
  toolArgsBuffersRef.current.set(
    toolCallId,
    (toolArgsBuffersRef.current.get(toolCallId) ?? '') + delta,
  );
},

// ── subscriber 改造 ──
onToolCallEndEvent({ toolCallId, toolCallName, toolCallArgs }) {
  const msgId = assistantMessageIdRef.current;
  if (!msgId) return;                                   // 无活跃回合 → 丢弃（不变）
  const bufferedDelta = toolArgsBuffersRef.current.get(toolCallId);
  toolArgsBuffersRef.current.delete(toolCallId);        // 用完即清，避免跨 run 残留
  const args = resolveToolCallArgs(toolCallArgs, bufferedDelta);
  updateChats((prev) =>
    prev.map((m) => (m.id === msgId ? upsertToolCall(m, { id: toolCallId, type: 'tool_call', name: toolCallName, args }) : m)),
  );
},

// ── resetRunContext 追加清理 ──
toolArgsBuffersRef.current.clear();
```

---

## 调用关系

```
TOOL_CALL_START ──► upsertToolCall(args: {})        ← 建项（loading）
TOOL_CALL_ARGS  ──► toolArgsBuffersRef 累积           ← 不落 UI
TOOL_CALL_END   ──► resolveToolCallArgs(args, buffer) ──► upsertToolCall(args)   ← 入参落地
TOOL_CALL_RESULT──► 回填 result / is_error（既有逻辑不变）
RUN_* 终态      ──► resetRunContext → toolArgsBuffersRef.clear()
```

---

## 设计要点

1. **delta 不即时落 UI**：`onToolCallArgsEvent` 若每片都 `updateChats`，会产生「残缺 JSON 一闪而过」且每帧重排 content；`reasoning` 之所以能边流边显示，是因为它产出的是**可渲染的纯文本**，而工具入参是可解析结构，语义不同。故只在 END 落一次。
2. **缓冲是 run 级状态，必须随 `resetRunContext` 清空**：否则上一 run 未收到 END 的 toolCallId 会把残留片段带给下一 run 的同名 id（与 `textBuffersRef.clear()` 的既有处置保持一致）。
3. **用 `delete` 而非保留**：与 `textBuffersRef` 在 END 时 `delete` 的做法一致；`reasoningBuffersRef` 例外（需持续引用到终态），工具入参无此需求。
4. **`resolveToolCallArgs` 返回的对象始终是普通对象**：保证 `upsertToolCall` 的「新 args 为空 → 保留旧 args」判定与 `ToolCallMessage.args` 的类型约束都不被破坏。
5. **不新增 `as unknown as`**：`upsertToolCall` 已封装了 Semi `ContentItem` 的类型逃逸（且已挂 `selfcheck:ignore-unwrap` 说明），hook 侧保持干净。
6. **handler 保持防御式风格**：无活跃回合（`msgId` 为空）一律静默丢弃，与既有 TOOL_CALL_* 分支一致，不引入新的报错路径。
