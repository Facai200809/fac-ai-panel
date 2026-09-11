# 步骤 1：`schemas/agent.ts` 新增工具入参增量事件类型

> 文件：`src/schemas/agent.ts`
> 依赖：无（叶子模块）

---

## 目标

为 `TOOL_CALL_ARGS`（工具入参增量）事件补齐协议类型与订阅者方法，作为步骤 2 分发、步骤 4 兜底的类型基础。

---

## 模块结构

```
src/schemas/
└── agent.ts        # 追加 1 个 interface + 1 个 subscriber 方法 + 导出条目
```

---

## 核心定义

```ts
/**
 * 工具入参增量（raw `TOOL_CALL_ARGS`）。
 * delta 的分片边界由 LLM 输出流决定，单个 delta 不保证是完整 JSON，
 * 消费方 MUST 先累积再解析（见 use-ag-ui-chat 的兜底逻辑）。
 */
interface ToolCallArgsPayload {
  toolCallId: string;
  /** 增量 JSON 片段 */
  delta: string;
}

interface AgentSubscriber {
  // …既有方法保持不变…
  /**
   * 工具入参增量：累积后作为 TOOL_CALL_END 未携带 args 时的兜底来源。
   * 仅兜底、非主路径——主路径以 TOOL_CALL_END.toolCallArgs 为权威（ADR-016 决策 2）。
   */
  onToolCallArgsEvent?(p: ToolCallArgsPayload): void;
}
```

导出清单新增：`ToolCallArgsPayload`。

---

## 调用关系

```
services/chat-agent.ts  dispatch(raw)
        │  case 'TOOL_CALL_ARGS'
        ▼
  subscriber.onToolCallArgsEvent({ toolCallId, delta })
        │
        ▼
components/f-ai-chat/use-ag-ui-chat.ts  累积进 toolArgsBuffersRef
```

---

## 设计要点

1. **只加类型与可选方法，不加逻辑**：`schemas/` 是叶子模块，红线禁止放置函数与副作用。
2. **方法声明为可选（`?`）**：与既有 subscriber 方法一致，保证已有实现与测试桩不因新增方法而破坏（消费者可忽略该事件）。
3. **`delta` 类型定死为 `string`**：与 `TEXT_MESSAGE_CONTENT` / `REASONING_MESSAGE_CONTENT` 的 `delta` 语义保持一致，分片累积职责归 hook（同 `textBuffersRef` / `reasoningBuffersRef` 的既有模式），不在 schemas 层做解析。
