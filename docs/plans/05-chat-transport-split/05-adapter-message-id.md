# 步骤 05：ag-ui-adapter 内容项 messageId 化

> 文件：`src/components/f-ai-chat/ag-ui-adapter.ts`、`src/test/component/f-ai-chat/ag-ui-adapter.test.ts`
> 依赖：[步骤 01](./01-schemas-and-deps.md)（AgentInterrupt 取代 @ag-ui/core Interrupt）

---

## 目标

为防御机制提供结构基础：文本 / 思考内容项携带 `messageId`（供「去 messages 按 id 查找」），新增按 id 查找 / 替换辅助函数；工具调用按 `toolCallId` 去重（防重连重复追加）；`interruptToAskUserMessage` 改收 `AgentInterrupt`。

---

## 模块结构

```
src/components/f-ai-chat/ag-ui-adapter.ts   [改造]
src/test/component/f-ai-chat/ag-ui-adapter.test.ts  [改造]
```

---

## 核心定义

```typescript
// 改动一：文本 / 思考内容项携带 messageId（运行时通道注入；历史通道不传）
/**
 * 文本消息：携带 messageId 的内容项。
 * id 用于运行时流式通道的防御性查找（delta/end 按 id 定位内容项，找不到则丢弃，ADR-006 补充决策）。
 */
function buildTextContentItem(textBuffer: string, messageId?: string): SemiContentItem {
  // return {
  //   ...(messageId ? { id: messageId } : {}),          // id 为运行时查找键（宽松处理，同 ask_user）
  //   type: 'message',
  //   role: 'assistant',
  //   content: [{ type: 'output_text', text: textBuffer }],
  // }
}

function buildReasoningContentItem(reasoningBuffer: string, messageId?: string): SemiContentItem {
  // 同上，type: 'reasoning'，携带 id
}

// 改动二：按 messageId 查找 / 替换辅助（防御机制核心查找原语）

/**
 * 在 chats 列表中查找「content 含指定 messageId 内容项」的助手消息。
 * 找不到返回 undefined → 调用方静默丢弃（孤儿 delta/end，未收到过对应 start）。
 */
function findMessageWithContentItem(
  chats: SemiMessage[],
  messageId: string,
): SemiMessage | undefined {
  // return chats.find((m) =>
  //   Array.isArray(m.content) &&
  //   (m.content as SemiContentItem[]).some((item) => item?.id === messageId),
  // )
}

/**
 * 在助手消息 content 中按 messageId 替换内容项（文本/思考增量更新）。
 * 未找到则追加新项（STARted 幂等兜底）；随后经 withSortedContent 保持展示顺序。
 */
function replaceContentItemById(
  message: SemiMessage,
  messageId: string,
  newItem: SemiContentItem,
): SemiMessage {
  // const content = Array.isArray(message.content) ? (message.content as SemiContentItem[]) : []
  // const idx = content.findIndex((item) => item?.id === messageId)
  // if (idx === -1) return { ...message, content: [...content, newItem] }        // 兜底追加
  // const next = content.slice(); next[idx] = newItem
  // return { ...message, content: next }
}

// 改动三：工具调用按 toolCallId 去重（重连/重复 TOOL_CALL_END 不重复追加）
function appendToolCallToGroup(
  message: SemiMessage,
  toolCallId: string,
  toolCallName: string,
  args: Record<string, unknown>,
): SemiMessage {
  // 现有逻辑前增加一步：最后一个 tool_call_group 的 children 中已存在 id === toolCallId
  //   → 仅更新该子项（name/args），不再追加新项
}

// 改动四：中断映射改收 AgentInterrupt（schemas/agent），不再依赖 @ag-ui/core
import type { AgentInterrupt } from '@/schemas/agent';
// 移除：import type { Interrupt } from '@ag-ui/core';

function interruptToAskUserMessage(interrupt: AgentInterrupt): AskUserMessage { /* 逻辑不变 */ }
function isAskUserInterrupt(interrupt: AgentInterrupt): boolean {
  return interrupt.reason === 'input_required';
}
```

导出区新增：`findMessageWithContentItem` / `replaceContentItemById`；类型导出保持 `SemiMessage` / `SemiContentItem`。

---

## 调用关系

```
ag-ui-adapter.ts
  ├──► schemas/agent（AgentInterrupt）
  └──► use-ag-ui-chat.ts（buildTextContentItem(msgId) / findMessageWithContentItem / replaceContentItemById / appendToolCallToGroup）
```

---

## 设计要点

1. **内容项用扩展类型，不引入 `as unknown as`**：Semi 原生 `ContentItem` 类型不含 `id`/`children`/`result` 等自定义字段。本步骤在 adapter 内将局部 `SemiContentItem` 类型扩展为交叉类型（如 `type SemiContentItem = ContentItem | (ContentItem & { id?: string; children?: ToolCallMessage[]; result?: string; is_error?: boolean })`），携带 messageId 的文本/思考项与 tool_call_group/ask_user 等自定义项一律以扩展类型直接构造。**现状代码中 3 处 `as unknown as SemiContentItem`（tool_call_group 构造/回填）属 selfcheck `forbidden_panics` 命中项（error_handling 检查，WARN 级），本步骤改造 ag-ui-adapter.ts 时一并清除**——selfcheck 按「变更文件全量内容」扫描，不清理会污染本文件的 WARN 报告。
2. **查找原语收敛在 adapter**：`findMessageWithContentItem` / `replaceContentItemById` 是「去 messages 找」的纯函数实现，可单测；hook 只组合调用，不含查找细节（符合 adapter 无状态纯函数定位）。
3. **历史通道不传 messageId**：`buildTextContentItem(text)` 无 id——历史适配（adaptMessages）走旧结构；只有运行时通道注入 id，避免污染历史渲染。
4. **工具调用去重**：现状 `TOOL_CALL_END` 无脑追加，重连导致重复事件时会重复渲染同一次调用；按 `toolCallId` 幂等化是防御机制在工具事件上的对称处理。
