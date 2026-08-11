# 步骤 02：ag-ui-adapter.ts — 事件→Semi 映射纯函数

> 文件：`src/components/f-ai-chat/ag-ui-adapter.ts`
> 依赖：[步骤 01](./01-types.md)（引用渲染 props 类型）

---

## 目标

实现一组**纯函数**，将 ag-ui 事件回调参数转换为 Semi `AIChatDialogue` 可渲染的 `Message` / `ContentItem` 结构。无状态、无副作用，便于单测。

---

## 模块结构

```
src/components/f-ai-chat/
└── ag-ui-adapter.ts    ← 本步骤唯一文件
```

---

## 核心定义

```typescript
// ag-ui-adapter.ts
import type {
  RunStartedEvent,
  TextMessageContentEvent,
  TextMessageEndEvent,
  ToolCallEndEvent,
  ToolCallResultEvent,
  ReasoningMessageContentEvent,
  ReasoningMessageEndEvent,
} from '@ag-ui/client';

// Semi Message / ContentItem 类型从组件实例派生（不直接 import Semi 内部类型文件）
import type { ComponentProps } from 'react';
import type { AIChatDialogue } from '@douyinfe/semi-ui';

type SemiMessage = NonNullable<ComponentProps<typeof AIChatDialogue>['chats']>[number];
type SemiContentItem = NonNullable<Extract<SemiMessage['content'], ArrayLike<unknown>>>[number];

// ════════════════════════════════════════════
// 消息工厂
// ════════════════════════════════════════════

/** 生成唯一消息 ID（组件内部使用，不追求全局唯一） */
function generateMessageId(): string {
  // 实现占位：`msg-${Date.now()}-${counter++}`
}

/**
 * 创建助手占位消息（RUN_STARTED 时调用）。
 * status = 'in_progress'，content 初始为空数组。
 */
function createAssistantPlaceholder(event: RunStartedEvent): SemiMessage {
  // 实现占位
}

/**
 * 创建用户消息（onMessageSend 时调用）。
 * status = 'completed'。
 */
function createUserMessage(text: string): SemiMessage {
  // 实现占位
}

// ════════════════════════════════════════════
// ContentItem 生成函数
// ════════════════════════════════════════════

/**
 * 文本消息：将累积的 textMessageBuffer 包装为 Semi OutputMessage。
 * 由 TEXT_MESSAGE_CONTENT（增量）或 TEXT_MESSAGE_END（收尾）调用。
 */
function buildTextContentItem(textBuffer: string): SemiContentItem {
  // 返回 { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: textBuffer }] }
}

/**
 * 工具调用：将 ag-ui 的 toolCallName + toolCallArgs 包装为 Semi CustomToolCall。
 * 由 TOOL_CALL_END 调用（完整参数已由 ag-ui 累积）。
 */
function buildToolCallContentItem(
  toolCallId: string,
  toolCallName: string,
  args: Record<string, unknown>,
): SemiContentItem {
  // 返回 { type: 'custom_tool_call', call_id: toolCallId, name: toolCallName, input: JSON.stringify(args) }
}

/**
 * 工具调用结果：在已有 CustomToolCall 上附加 result。
 * 由 TOOL_CALL_RESULT 调用。
 */
function withToolCallResult(
  contentItem: SemiContentItem,
  result: string,
): SemiContentItem {
  // 返回 { ...contentItem, result }
}

/**
 * 思考块：将累积的 reasoningMessageBuffer 包装为 Semi Reasoning。
 * 由 REASONING_MESSAGE_CONTENT（增量）或 REASONING_MESSAGE_END（收尾）调用。
 */
function buildReasoningContentItem(reasoningBuffer: string): SemiContentItem {
  // 返回 { type: 'reasoning', content: [{ type: 'output_text', text: reasoningBuffer }] }
}

// ════════════════════════════════════════════
// 消息更新辅助
// ════════════════════════════════════════════

/**
 * 向指定助手消息的 content 追加一个 ContentItem。
 * 返回新消息对象（不可变更新）。
 */
function appendContentItem(
  message: SemiMessage,
  item: SemiContentItem,
): SemiMessage {
  // 返回 { ...message, content: [...(message.content as []), item] }
}

/**
 * 替换指定助手消息 content 中的最后一个特定类型 item。
 * 用于文本/思考的增量更新（替换旧 buffer 版本为新 buffer 版本）。
 */
function replaceLastContentItemOfType(
  message: SemiMessage,
  type: string,
  newItem: SemiContentItem,
): SemiMessage {
  // 实现占位：从 content 尾部找 type 匹配项，替换
}

/**
 * 更新消息 status。
 */
function withStatus(message: SemiMessage, status: string): SemiMessage {
  // 返回 { ...message, status }
}

// ════════════════════════════════════════════
// 导出
// ════════════════════════════════════════════

export {
  generateMessageId,
  createAssistantPlaceholder,
  createUserMessage,
  buildTextContentItem,
  buildToolCallContentItem,
  withToolCallResult,
  buildReasoningContentItem,
  appendContentItem,
  replaceLastContentItemOfType,
  withStatus,
};

// 类型导出（供 hook 使用）
export type { SemiMessage, SemiContentItem };
```

---

## 调用关系

```
use-ag-ui-chat.ts（步骤 04）
  │
  │  onTextMessageContentEvent(event, textMessageBuffer)
  │    → buildTextContentItem(textMessageBuffer)
  │    → replaceLastContentItemOfType(message, 'message', newItem)
  │
  │  onToolCallEndEvent(event, toolCallName, toolCallArgs)
  │    → buildToolCallContentItem(id, name, args)
  │    → appendContentItem(message, item)
  │
  │  onToolCallResultEvent(event)
  │    → withToolCallResult(item, result)
  │
  │  onReasoningMessageContentEvent(event, reasoningBuffer)
  │    → buildReasoningContentItem(reasoningBuffer)
  │    → replaceLastContentItemOfType(message, 'reasoning', newItem)
  │
  │  onRunStartedEvent / onRunFinishedEvent / onRunErrorEvent
  │    → createAssistantPlaceholder / withStatus(completed|failed)
  │
  └─ onMessageSend(text)
       → createUserMessage(text)
```

---

## 设计要点

1. **纯函数无状态**：所有函数接收输入返回新对象，不持有任何可变状态。状态累积由 hook（步骤 04）负责，adapter 只做结构转换。便于单测——输入即输出，无 mock 需求。

2. **利用 ag-ui 内置缓冲**：`AgentSubscriber` 的 `onTextMessageContentEvent` 已提供 `textMessageBuffer`（累积文本），`onToolCallArgsEvent` 已提供 `partialToolCallArgs`。adapter 无需自己维护缓冲，直接消费 ag-ui 累积好的值。

3. **增量更新策略**：文本/思考的逐字渲染用 `replaceLastContentItemOfType`——每次 delta 到来时，用最新 buffer 重建 ContentItem 并替换旧版本，而非追加新 item。这样一条消息内只有一个文本块（而非 N 个碎片），渲染正确。

4. **Semi ContentItem type 对齐**：`CustomToolCall` 的 `type` 用 Semi 定义的 `'custom_tool_call'`（对应 `ContentItem` 中的 `CustomToolCall`），`input` 为 `JSON.stringify(args)`。这些 type 字符串需在实现时与 Semi `AIChatDialogue` 的 `renderDialogueContentItem` 接受的 key 对齐。

5. **SemiMessage 类型从组件派生**：`ComponentProps<typeof AIChatDialogue>['chats']` 提取 Semi 原生 `Message` 类型，避免 import Semi 内部 `.d.ts` 路径（不稳定），也保证版本升级时类型自动跟随。
