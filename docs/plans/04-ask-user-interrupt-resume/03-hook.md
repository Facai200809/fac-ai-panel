# 步骤 03：hook 状态机扩展

> 文件：`src/components/f-ai-chat/use-ag-ui-chat.ts`
> 依赖：[步骤 01](./01-schemas.md)（ResumeEntry 类型）、[步骤 02](./02-adapter.md)（interruptToAskUserMessage / AgUiChatRunState waiting）

---

## 目标

扩展 `useAgUiChat` hook：`onRunFinishedEvent` 分支处理 interrupt；新增 `resumeRun` 动作；输入框锁定条件扩 `waiting`；`TOOL_CALL_RESULT` 事件回填 AskUserMessage result。

---

## 模块结构

```
src/components/f-ai-chat/use-ag-ui-chat.ts   [改造]
```

---

## 核心定义

### 1. onRunFinishedEvent 扩展（分支 interrupt）

现有 `onRunFinishedEvent` 只处理 success。改造为按 `outcome.type` 分支：

```typescript
import type { RunFinishedEvent } from '@ag-ui/core';

// onRunFinishedEvent 接收 event 参数（含 outcome）
onRunFinishedEvent({ event }) {
  const msgId = assistantMessageIdRef.current;

  // 占位消息置 completed（无论 success 还是 interrupt）
  if (msgId) {
    updateChats((prev) =>
      prev.map((m) => (m.id === msgId ? withStatus(m, 'completed') : m)),
    );
  }
  setGenerating(false);

  // 按 outcome 分支
  if (event.outcome?.type === 'interrupt') {
    // ── interrupt 分支：进入 waiting，映射 AskUserMessage ──
    updateRunState('waiting');
    const interrupts = event.outcome.interrupts ?? [];
    const askUserMsgs = interrupts
      .filter(isAskUserInterrupt)
      .map(interruptToAskUserMessage);
    if (askUserMsgs.length > 0) {
      // 追加 AskUserMessage 到当前占位消息的 content
      updateChats((prev) =>
        prev.map((m) => {
          if (m.id !== msgId) return m;
          const content = Array.isArray(m.content) ? m.content : [];
          return { ...m, content: [...content, ...askUserMsgs] };
        }),
      );
    }
  } else {
    // ── success 分支：回到 idle ──
    updateRunState('idle');
  }
  assistantMessageIdRef.current = null;
},
```

### 2. TOOL_CALL_RESULT 事件回填 AskUserMessage result

现有 `onToolCallResultEvent` 只回填 `custom_tool_call` 的 result。扩展为同时回填 `ask_user` 类型：

```typescript
onToolCallResultEvent({ event }) {
  const msgId = assistantMessageIdRef.current;
  if (!msgId) return;
  const { toolCallId, content: result } = event;
  updateChats((prev) =>
    prev.map((m) => {
      if (m.id !== msgId || !Array.isArray(m.content)) return m;
      const content = m.content as SemiContentItem[];
      const nextContent = content.map((item) => {
        // custom_tool_call（已有逻辑）
        if ('call_id' in item && item.call_id === toolCallId) {
          return withToolCallResult(item, result);
        }
        // ask_user（新增）
        if (item.type === 'ask_user' && item.id === toolCallId) {
          return { ...item, result };
        }
        return item;
      });
      return { ...m, content: nextContent };
    }),
  );
},
```

### 3. 新增 resumeRun 动作

```typescript
import type { ResumeEntry } from '@/schemas/chat';

/**
 * resume 恢复 run：构造 ResumeEntry[] 合并进 runParameters 经 agent.runAgent 发送。
 * 由 AskUserCard 提交触发。仅 runState='waiting' 时有效。
 * resume 由组件内部状态机注入，叠加在 pages 提供的 runParameters（tools/context/forwardedProps）之上（ADR-005 §2）。
 */
const resumeRun = useCallback(
  async (entries: ResumeEntry[]) => {
    if (runState !== 'waiting') return; // 非 waiting 态不执行

    const subscriber = buildSubscriber();
    try {
      await agent.runAgent({ ...runParameters, resume: entries }, subscriber);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      onError?.(error);
      updateRunState('error');
      setGenerating(false);
    }
  },
  [runState, agent, runParameters, buildSubscriber, onError, updateRunState],
);
```

### 4. hook 返回值扩展

```typescript
interface UseAgUiChatReturn {
  // ... 现有字段 ...
  resumeRun: (entries: ResumeEntry[]) => Promise<void>;
}
```

### 5. sendMessage 防重入扩展

```typescript
// 现有：if (generating) return;
// 改为：
if (generating || runState === 'waiting') return;
```

---

## 调用关系

```
use-ag-ui-chat.ts
  ├── interruptToAskUserMessage ◄── ag-ui-adapter.ts (步骤02)
  ├── isAskUserInterrupt ◄── ag-ui-adapter.ts (步骤02)
  ├── resumeRun ──► agent.runAgent({ ...runParameters, resume }) ──► POST /chat
  └── (返回) resumeRun ──► index.tsx ──► AskUserCard.onSubmit
```

---

## 设计要点

1. **AskUserMessage 追加到占位消息 content**：RUN_FINISHED{interrupt} 到达时，占位助手消息仍在（同一次 run），把 AskUserMessage 追加到其 content 数组末尾，与文本块 / 工具调用同级渲染。
2. **resumeRun 复用 buildSubscriber + 合并 runParameters**：resume 本质是一次新的 runAgent 调用，事件订阅逻辑（RUN_STARTED 增量等）完全一致，复用现有 subscriber 构建函数。`{ ...runParameters, resume: entries }` 确保 pages 配置的 tools/context/forwardedProps 不丢失——resume 是叠加在 runParameters 之上而非替换（ADR-005 §2）。
3. **resumeRun 防重入用 runState**：`runState !== 'waiting'` 时直接 return，避免在非中断态误触发 resume。
4. **TOOL_CALL_RESULT 同时回填两类 ContentItem**：`custom_tool_call`（普通工具调用）和 `ask_user`（中断卡片）都可能收到 result，用 `call_id` / `id` 字段分别匹配。判断顺序先 custom_tool_call 再 ask_user，互不干扰。
5. **sendMessage 防重入扩 waiting**：waiting 态输入框已禁用，此为双保险——即使输入框没锁住，sendMessage 也会被拦截。
