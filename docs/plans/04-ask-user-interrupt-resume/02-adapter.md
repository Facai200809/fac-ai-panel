# 步骤 02：adapter 映射 + types 扩展

> 文件：`src/components/f-ai-chat/ag-ui-adapter.ts`、`src/components/f-ai-chat/types.ts`
> 依赖：[步骤 01](./01-schemas.md)（AskUserMessage / AskUserArgs / ResumeEntry 类型）

---

## 目标

adapter 新增 interrupt→AskUserMessage 映射函数；types.ts 扩展 `AgUiChatRunState` 增 `waiting` + 新增 AskUserCardProps + FAiChatProps 增 conversationStatus / onAskUserSubmit 字段。

---

## 模块结构

```
src/components/f-ai-chat/
├── ag-ui-adapter.ts   [改造] 新增 interrupt→AskUserMessage 映射
└── types.ts           [改造] AgUiChatRunState 扩展 + 新 props 类型
```

---

## 核心定义

### ag-ui-adapter.ts 新增函数

```typescript
import type { AskUserMessage, AskUserArgs } from '@/schemas/chat';
import type { Interrupt } from '@ag-ui/core';

/**
 * 将 RUN_FINISHED.outcome.interrupts[] 的单个 interrupt 映射为 AskUserMessage。
 * 通道二（运行时）专用——不带 result（后续 TOOL_CALL_RESULT 事件回填）。
 */
function interruptToAskUserMessage(interrupt: Interrupt): AskUserMessage {
  // metadata 是后端透传的 tool_use 完整参数
  const metadata = (interrupt.metadata ?? {}) as Partial<AskUserArgs>;
  return {
    id: interrupt.id,
    type: 'ask_user',
    args: {
      question: metadata.question ?? interrupt.message ?? '',
      type: metadata.type,
      options: metadata.options,
    },
    // 无 result——TOOL_CALL_RESULT 事件会回填
  };
}

/**
 * 类型守卫：判断 interrupt 是否为 ask_user 类型（reason=input_required）。
 */
function isAskUserInterrupt(interrupt: Interrupt): boolean {
  return interrupt.reason === 'input_required';
}
```

导出区追加：

```typescript
export { interruptToAskUserMessage, isAskUserInterrupt };
```

### types.ts 扩展

```typescript
// AgUiChatRunState 增 waiting（ADR-005 §3）
type AgUiChatRunState = 'idle' | 'running' | 'waiting' | 'error' | 'cancelled';

// ── AskUserCard props ──
import type { AskUserArgs } from '@/schemas/chat';
import type { ConversationStatus } from '@/schemas/chat';

/**
 * AskUserCard 问答卡片 props。
 * 由 FAiChat 经 renderers 注入 AskUserCard 时传入。
 */
interface AskUserCardProps {
  /** 工具调用 ID（resume 时回填到 interruptId） */
  id: string;
  /** 问题参数 */
  args: AskUserArgs;
  /** 用户答案（有 = disabled，无 = 可交互） */
  result?: string;
  /** 当前会话状态（running 态也 disable） */
  conversationStatus: ConversationStatus;
  /** 提交回调（由 FAiChat 注入，内部走 resume） */
  onSubmit: (payload: string | string[]) => void;
  /** 取消回调（可选） */
  onCancel?: () => void;
}

// ── FAiChatProps 新增字段 ──
interface FAiChatProps {
  // ... 现有字段不变 ...

  // ── 中断交互（ADR-005）──
  /** 当前会话状态，用于驱动 AskUserCard disable 逻辑 + 输入框锁定 */
  conversationStatus?: ConversationStatus;
}
```

导出区追加 `AskUserCardProps`。

---

## 调用关系

```
ag-ui-adapter.ts
  ├──► (被) use-ag-ui-chat.ts onRunFinishedEvent 调用 interruptToAskUserMessage
  └──► (被) pages/chat/adapt-messages.ts 复用映射逻辑（tool_use→AskUserMessage）

types.ts
  ├──► (被) use-ag-ui-chat.ts 使用 AgUiChatRunState
  ├──► (被) renderers/ask-user-card.tsx 使用 AskUserCardProps
  └──► (被) index.tsx 使用 FAiChatProps.conversationStatus
```

---

## 设计要点

1. **interruptToAskUserMessage 是纯函数**：无副作用，便于单测。接收 ag-ui 的 `Interrupt` 类型（从 `@ag-ui/core` 导入），输出领域 `AskUserMessage`。`metadata` 字段用 Partial 守卫——后端可能缺字段，缺省时 question 回退到 `interrupt.message`。
2. **不在此层判断 result 有无**：映射函数只负责结构转换，result 由调用方（hook 的 `TOOL_CALL_RESULT` 事件 / adapt-messages 的聚合）回填。卡片侧统一看 result。
3. **AskUserCardProps.onSubmit 是数据而非控制**：payload 类型为 `string | string[]`，AskUserCard 不关心 payload 怎么用——它只收集用户输入上抛，resume 逻辑在 FAiChat/hook 层。
4. **conversationStatus 从 pages 注入**：components 禁依赖 stores，会话状态由 pages 读取 store 后经 props 传入，符合依赖方向。
5. **isAskUserInterrupt 用 reason 判断**：集成指南明确 `reason=input_required` 是 ask_user 触发，`reason=tool_call` 是 Hook Suspend（本批不处理）。
