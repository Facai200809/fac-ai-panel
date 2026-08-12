# 步骤 01：schemas 类型扩展

> 文件：`src/schemas/chat.ts`
> 依赖：无（叶子模块，一切的基础）

---

## 目标

新增中断交互所需的 4 个领域类型，为 adapter / hook / 卡片 / adapt-messages 提供类型基础。

---

## 模块结构

```
src/schemas/chat.ts   [改造] 追加类型定义 + 导出
```

---

## 核心定义

在现有 `Conversation` 之前追加 `ConversationStatus`，在文件末尾导出区追加新类型。

```typescript
// ════════════════════════════════════════════
// 会话状态枚举（ADR-005，对齐后端 Conversation.status）
// ════════════════════════════════════════════

/**
 * 会话生命周期状态（后端 source of truth）。
 * - active / completed / budget_exhausted / failed：可发起新消息
 * - running：agent 执行中，禁止发起新请求（后端 422）
 * - waiting：ask_user 中断待决策，必须先 resume 才能继续
 * - stopped / error：后端预留态
 */
type ConversationStatus =
  | 'active'
  | 'running'
  | 'completed'
  | 'budget_exhausted'
  | 'waiting'
  | 'failed'
  | 'stopped'
  | 'error';

// ════════════════════════════════════════════
// ask_user 工具参数（interrupt.metadata / tool_use.input 通用结构）
// ════════════════════════════════════════════

/** ask_user 提问类型 */
type AskUserType = 'text' | 'single_select' | 'multi_select';

/**
 * ask_user 工具入参 / interrupt.metadata 结构。
 * 来源：TOOL_CALL_ARGS 拼接的完整 JSON（运行时）或 tool_use.input（历史消息）。
 */
interface AskUserArgs {
  /** 问题文本 */
  question: string;
  /** 提问类型，缺省按 text 处理 */
  type?: AskUserType;
  /** 选项列表（single_select / multi_select 才有） */
  options?: string[];
}

// ════════════════════════════════════════════
// AskUserMessage（chats 列表中的统一中断消息，ADR-005 §1）
// ════════════════════════════════════════════

/**
 * ask_user 问答卡片的数据载体（chats 中的一种特殊 ContentItem / Message）。
 * 两通道（历史 adaptMessages / 运行时 RUN_FINISHED）均映射为此类型。
 * 卡片 UI 只看 result 有无决定可交互性（见 ADR-005 §5）。
 */
interface AskUserMessage {
  /** 工具调用 ID（= interrupt.id = tool_use_id = call_id，resume 时回填） */
  id: string;
  /** 固定标识，用于 Semi ContentItem renderer 分流 */
  type: 'ask_user';
  /** 问题参数 */
  args: AskUserArgs;
  /** 用户答案（有 = 已回答 disabled，无 = 可交互）；由 tool_result 或 TOOL_CALL_RESULT 事件回填 */
  result?: string;
}

// ════════════════════════════════════════════
// ResumeEntry（ag-ui 恢复条目，构造 POST /chat resume 请求）
// ════════════════════════════════════════════

/**
 * resume 恢复条目（对应 ag-ui ResumeEntry，payload 格式按 AskUserType）。
 * - text / single_select：payload 为 string
 * - multi_select：payload 为 string[]
 */
interface ResumeEntry {
  /** 关联的中断 ID（= AskUserMessage.id） */
  interruptId: string;
  /** 恢复状态 */
  status: 'resolved' | 'cancelled';
  /** 用户决策内容（cancelled 时省略） */
  payload?: string | string[];
}
```

导出区追加：

```typescript
export type {
  // ... 现有导出 ...
  ConversationStatus,
  AskUserType,
  AskUserArgs,
  AskUserMessage,
  ResumeEntry,
};
```

---

## 调用关系

```
schemas/chat.ts
  ├──► components/f-ai-chat/types.ts       (AskUserMessage / AskUserArgs 类型)
  ├──► components/f-ai-chat/ag-ui-adapter.ts (AskUserMessage / ResumeEntry 类型)
  ├──► components/f-ai-chat/use-ag-ui-chat.ts (ResumeEntry 类型)
  ├──► components/f-ai-chat/renderers/ask-user-card.tsx (AskUserArgs 类型)
  ├──► pages/chat/adapt-messages.ts         (AskUserMessage 类型)
  └──► pages/chat/index.tsx                 (ConversationStatus 类型)
```

---

## 设计要点

1. **Conversation.status 收敛为枚举**：当前 `status: string` 改为 `status: ConversationStatus`，让 TypeScript 在消费侧收窄，避免散落的字符串比较错误。枚举值严格对齐后端集成指南 §一。
2. **AskUserArgs 统一 tool_use.input 与 interrupt.metadata**：两通道数据结构一致（后端透传），用同一 interface 描述，避免维护两份。`type` 可选——缺省按 `text` 处理（后端 text 类型可能不带 type 字段）。
3. **AskUserMessage 是 ContentItem 不是 Message**：它作为助手消息 `content: ContentItem[]` 的一个元素存在（与 `custom_tool_call` 同级），而非独立消息。`type: 'ask_user'` 作为判别字段，Semi 的 `renderDialogueContentItem` map 据此分流到 AskUserCard。
4. **ResumeEntry 对齐 ag-ui client**：字段名与 `@ag-ui/client` 的 `ResumeEntry` 一致（`interruptId` / `status` / `payload`），构造后直接传给 `agent.runAgent({ resume })`，无需字段映射。
5. **payload 为联合类型**：`string | string[]` 覆盖 text/single_select（string）与 multi_select（string[]），构造时按 `AskUserType` 决定。
