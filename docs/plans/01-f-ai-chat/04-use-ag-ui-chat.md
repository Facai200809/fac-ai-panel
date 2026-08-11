# 步骤 04：use-ag-ui-chat.ts — 内部 hook 状态机

> 文件：`src/components/f-ai-chat/use-ag-ui-chat.ts`
> 依赖：[步骤 01](./01-types.md)（类型）、[步骤 02](./02-ag-ui-adapter.md)（adapter 纯函数）

---

## 目标

实现内部 hook `useAgUiChat`，封装 ag-ui 事件订阅 → Semi `chats` 状态机。管理消息列表、`generating`、`runState`，暴露 `sendMessage` / `stopGenerate` 动作。支持半受控与完全受控两种模式。

---

## 模块结构

```
src/components/f-ai-chat/
└── use-ag-ui-chat.ts    ← 本步骤唯一文件
```

---

## 核心定义

```typescript
// use-ag-ui-chat.ts
import { useState, useRef, useCallback, useEffect } from 'react';
import type { AbstractAgent, RunAgentInput } from '@ag-ui/client';
import type { ComponentProps } from 'react';
import type { AIChatDialogue } from '@douyinfe/semi-ui';

import type { AgUiChatRunState, StepRenderProps } from './types';
import {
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
} from './ag-ui-adapter';
import type { SemiMessage } from './ag-ui-adapter';

// ════════════════════════════════════════════
// hook 返回值类型
// ════════════════════════════════════════════

type SemiChats = ComponentProps<typeof AIChatDialogue>['chats'];

interface UseAgUiChatParams {
  agent: AbstractAgent;
  // 受控模式
  controlledChats?: SemiChats;
  onChatsChange?: (chats: SemiChats) => void;
  // 半受控
  initialMessages?: SemiChats;
  // 发送前转换（作用于 agent 的 messages 数组）
  transformInput?: (messages: Message[]) => Message[];
  runParameters?: RunAgentParameters;
  // 钩子
  onMessagesChange?: (messages: SemiChats) => void;
  onRunStateChange?: (state: AgUiChatRunState) => void;
  onError?: (error: Error) => void;
}

interface UseAgUiChatReturn {
  // 渲染数据
  chats: SemiChats;
  steps: StepRenderProps[];
  generating: boolean;
  runState: AgUiChatRunState;
  // 动作
  sendMessage: (text: string) => Promise<void>;
  stopGenerate: () => void;
}

// ════════════════════════════════════════════
// hook 实现
// ════════════════════════════════════════════

/**
 * ag-ui 事件 → Semi chats 状态机 hook。
 * 内部使用，不对外导出（仅 index.tsx 使用）。
 */
function useAgUiChat(params: UseAgUiChatParams): UseAgUiChatReturn {
  const {
    agent,
    controlledChats,
    onChatsChange,
    initialMessages,
    transformInput,
    runParameters,
    onMessagesChange,
    onRunStateChange,
    onError,
  } = params;

  // ── 状态 ──
  const isControlled = controlledChats !== undefined;
  const [internalChats, setInternalChats] = useState<SemiChats>(initialMessages ?? []);
  const [generating, setGenerating] = useState(false);
  const [runState, setRunState] = useState<AgUiChatRunState>('idle');

  // 当前助手占位消息 ID（RUN_STARTED 追加，后续事件更新此消息）
  const assistantMessageIdRef = useRef<string | null>(null);

  // 步骤列表（STEP_STARTED 推入，STEP_FINISHED 标记完成）
  const [steps, setSteps] = useState<StepRenderProps[]>([]);

  // chats 的统一访问/更新层
  const chats = isControlled ? controlledChats : internalChats;

  // 统一更新 chats（受控→回调上抛；半受控→setInternalChats）
  const updateChats = useCallback((updater: (prev: SemiChats) => SemiChats) => {
    if (isControlled) {
      // 受控：计算新值，上抛 onChatsChange
      // 实现占位
    } else {
      // 半受控：setInternalChats + onMessagesChange
      // 实现占位
    }
  }, [isControlled, onChatsChange, onMessagesChange]);

  const updateRunState = useCallback((state: AgUiChatRunState) => {
    setRunState(state);
    onRunStateChange?.(state);
  }, [onRunStateChange]);

  // ── AgentSubscriber 构建 ──

  /**
   * 构建 AgentSubscriber，在 runAgent 调用时传入。
   * 每个回调将事件经 adapter 转换后更新 chats。
   */
  const buildSubscriber = useCallback((): AgentSubscriber => {
    return {
      // 运行开始：追加助手占位消息
      onRunStartedEvent({ event }) {
        const placeholder = createAssistantPlaceholder(event);
        assistantMessageIdRef.current = placeholder.id as string;
        updateChats(prev => [...prev, placeholder]);
        setGenerating(true);
        updateRunState('running');
      },

      // 文本增量：更新占位消息的文本块
      onTextMessageContentEvent({ textMessageBuffer }) {
        const msgId = assistantMessageIdRef.current;
        if (!msgId) return;
        const newItem = buildTextContentItem(textMessageBuffer);
        updateChats(prev => prev.map(m =>
          m.id === msgId ? replaceLastContentItemOfType(m, 'message', newItem) : m
        ));
      },

      // 工具调用结束：追加 CustomToolCall
      onToolCallEndEvent({ toolCallName, toolCallArgs, event }) {
        const msgId = assistantMessageIdRef.current;
        if (!msgId) return;
        // event 为 ToolCallEndEvent，含 toolCallId 字段（ag-ui 协议保证）
        const toolCallId = 'toolCallId' in event ? event.toolCallId : generateMessageId();
        const item = buildToolCallContentItem(
          toolCallId,
          toolCallName,
          toolCallArgs,
        );
        updateChats(prev => prev.map(m =>
          m.id === msgId ? appendContentItem(m, item) : m
        ));
      },

      // 工具结果：更新已有 CustomToolCall 的 result
      onToolCallResultEvent({ event }) {
        // 实现占位：找到对应 toolCallId 的 item，withToolCallResult
      },

      // 思考增量：更新 Reasoning 块
      onReasoningMessageContentEvent({ reasoningMessageBuffer }) {
        const msgId = assistantMessageIdRef.current;
        if (!msgId) return;
        const newItem = buildReasoningContentItem(reasoningMessageBuffer);
        updateChats(prev => prev.map(m =>
          m.id === msgId ? replaceLastContentItemOfType(m, 'reasoning', newItem) : m
        ));
      },

      // 运行完成
      onRunFinishedEvent() {
        const msgId = assistantMessageIdRef.current;
        if (msgId) {
          updateChats(prev => prev.map(m =>
            m.id === msgId ? withStatus(m, 'completed') : m
          ));
        }
        setGenerating(false);
        updateRunState('idle');
        assistantMessageIdRef.current = null;
      },

      // 运行出错
      onRunErrorEvent({ event }) {
        const msgId = assistantMessageIdRef.current;
        if (msgId) {
          updateChats(prev => prev.map(m =>
            m.id === msgId ? withStatus(m, 'failed') : m
          ));
        }
        setGenerating(false);
        const err = new Error(event.message ?? 'Run failed');
        onError?.(err);
        updateRunState('error');
        assistantMessageIdRef.current = null;
      },

      // 步骤开始：推入活跃步骤
      onStepStartedEvent({ event }) {
        const stepName = 'stepName' in event ? event.stepName : '步骤';
        setSteps(prev => [...prev, { stepName, isActive: true }]);
      },

      // 步骤完成：标记对应步骤为非活跃
      onStepFinishedEvent({ event }) {
        const stepName = 'stepName' in event ? event.stepName : undefined;
        setSteps(prev => prev.map(s =>
          stepName && s.stepName === stepName ? { ...s, isActive: false } : s
        ));
      },

      // STATE_* / ACTIVITY_* / 其他事件：v1 不渲染（不报错）
    };
  }, [updateChats, updateRunState, onError]);

  // ── 动作 ──

  /**
   * 发送消息：追加用户消息 → runAgent。
   *
   * ag-ui 机制：用户输入不通过 RunAgentParameters 传递，而是先 push 到
   * `agent.messages`；runAgent 内部 prepareRunAgentInput 会自动从 agent.messages
   * 组装完整 RunAgentInput（含自动生成的 runId / threadId / state）。
   * RunAgentParameters 只承载 tools/context/forwardedProps/resume 等运行参数。
   */
  const sendMessage = useCallback(async (text: string) => {
    if (generating) return;  // 防重入

    // 1. 追加用户消息到 Semi chats（用于显示）
    const userMsg = createUserMessage(text);
    updateChats(prev => [...prev, userMsg]);

    // 2. 构造 ag-ui user Message 并加入 agent（供 runAgent 内部组装 RunAgentInput）
    const agUserMessage: Message = {
      id: generateMessageId(),
      role: 'user',
      content: text,
    };

    if (transformInput) {
      // transformInput 作用于 messages 数组：可追加 system prompt / 改写文本 / 附加上下文
      const transformedMessages = transformInput([...agent.messages, agUserMessage]);
      agent.setMessages(transformedMessages);
    } else {
      agent.addMessage(agUserMessage);
    }

    // 3. 构建 subscriber 并发起 run（runParameters 可选，含 tools/context/resume）
    const subscriber = buildSubscriber();
    try {
      await agent.runAgent(runParameters ?? {}, subscriber);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      onError?.(error);
      updateRunState('error');
      setGenerating(false);
    }
  }, [generating, agent, transformInput, runParameters, buildSubscriber, updateChats, onError, updateRunState]);

  /** 停止生成：abortRun + 占位消息置 cancelled */
  const stopGenerate = useCallback(() => {
    agent.abortRun();
    const msgId = assistantMessageIdRef.current;
    if (msgId) {
      updateChats(prev => prev.map(m =>
        m.id === msgId ? withStatus(m, 'cancelled') : m
      ));
    }
    setGenerating(false);
    updateRunState('cancelled');
    assistantMessageIdRef.current = null;
  }, [agent, updateChats, updateRunState]);

  // ── 卸载清理 ──
  useEffect(() => {
    return () => {
      // 卸载时如果仍在 running，尝试 abort
      if (agent.isRunning) {
        agent.abortRun();
      }
    };
  }, [agent]);

  return { chats, generating, runState, sendMessage, stopGenerate };
}

export type { UseAgUiChatParams, UseAgUiChatReturn };
export { useAgUiChat };
```

---

## 调用关系

```
index.tsx（步骤 05）
  │
  │  const { chats, steps, generating, sendMessage, stopGenerate } = useAgUiChat({
  │    agent, controlledChats: props.chats, onChatsChange: props.onChatsChange,
  │    initialMessages: props.initialMessages, transformInput, runParameters,
  │    onMessagesChange, onRunStateChange, onError,
  │  })
  │
  │  AIChatInput.onMessageSend → sendMessage(text)
  │  AIChatInput.onStopGenerate → stopGenerate()
  │  AIChatInput.generating ← generating
  │  AIChatDialogue.chats ← chats
  │  StepRenderer ← steps
  │
  └─ 内部调用链：
       sendMessage
         → createUserMessage(text)           [adapter] → updateChats（Semi 显示）
         → agent.addMessage(agUserMessage)   [或 transformInput→setMessages]
         → agent.runAgent(runParameters, subscriber)
              │
              ▼
         subscriber.onRunStartedEvent
           → createAssistantPlaceholder()     [adapter]
           → updateChats([…, userMsg, placeholder])
           → setGenerating(true)
              │
              ▼ (事件持续到来)
         subscriber.onTextMessageContentEvent
           → buildTextContentItem(buffer)     [adapter]
           → replaceLastContentItemOfType()   [adapter]
           → updateChats(更新占位消息)
         subscriber.onStepStartedEvent
           → setSteps([…, { stepName, isActive: true }])
              │
              ▼
         subscriber.onRunFinishedEvent
           → withStatus(msg, 'completed')     [adapter]
           → setGenerating(false)
```

---

## 设计要点

1. **`runAgent(parameters, subscriber)` 直接传 subscriber**：ag-ui client 的 `runAgent` 方法第二参数就是 `AgentSubscriber`，无需单独 `agent.subscribe()` + 手动管理订阅生命周期。run 结束后 subscriber 自动失效，卸载时只需 `abortRun()`（如有活跃 run）。

2. **半受控 vs 完全受控统一经 `updateChats`**：所有 chats 更新都走 `updateChats` 函数。受控模式下它调 `onChatsChange(newChats)` 上抛；半受控下调 `setInternalChats(newChats)` + `onMessagesChange(newChats)`。这样事件处理逻辑不关心模式，只在更新出口分叉。

3. **`assistantMessageIdRef` 追踪占位消息**：RUN_STARTED 时记录占位消息 ID，后续 TEXT/TOOL/REASONING 事件都通过这个 ID 找到目标消息做增量更新。run 结束后置 null。用 `useRef` 避免重渲染丢失。

4. **防重入**：`sendMessage` 开头检查 `generating`，`generating=true` 时直接 return（契约 MUST NOT）。配合 Semi `AIChatInput` 的 `generating` prop 自动禁用发送按钮 + 显示停止按钮。

5. **STEP_* 事件接线**：subscriber 的 `onStepStartedEvent` 推入活跃步骤、`onStepFinishedEvent` 标记完成，维护 `steps` 状态经 return 暴露给 index.tsx 渲染 `StepRenderer`。与 ADR-002 映射表「STEP_* → AIChatDialogue.Step」对齐。`event.stepName` 用 `in` 类型守卫取值（非 `as any`）。

6. **`updateChats` 的 `updater` 模式**：接收 `(prev) => next` 函数形式，类似 React setState 的函数式更新。在受控模式下也需基于 prev 计算——受控模式需在 ref 中持有最新值（或用 `useRef` 影子），因为 `controlledChats` 在回调闭包中可能过期。实现时用 `chatsRef.current` 作为 prev 源。
