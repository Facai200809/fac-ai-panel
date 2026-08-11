// use-ag-ui-chat.ts
// 内部 hook：封装 ag-ui 事件订阅 → Semi chats 状态机。
// 管理消息列表、generating、runState，暴露 sendMessage / stopGenerate。
// 支持半受控（initialMessages）与完全受控（controlledChats + onChatsChange）两种模式。
import { useState, useRef, useCallback, useEffect } from 'react';
import type { AbstractAgent, AgentSubscriber, Message, RunAgentParameters } from '@ag-ui/client';
import type { AIChatDialogueProps } from '@douyinfe/semi-ui/lib/es/aiChatDialogue/interface';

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
import type { SemiContentItem } from './ag-ui-adapter';

// ════════════════════════════════════════════
// hook 参数与返回值类型
// ════════════════════════════════════════════

/** Semi chats 列表类型（Message[] | undefined） */
type SemiChats = AIChatDialogueProps['chats'];

interface UseAgUiChatParams {
  agent: AbstractAgent;
  /** 完全受控模式：传入则组件不自管 chats，所有变更经 onChatsChange 上抛 */
  controlledChats?: SemiChats;
  onChatsChange?: (chats: SemiChats) => void;
  /** 半受控模式初始消息 */
  initialMessages?: SemiChats;
  /** 发送前改写 ag-ui messages 数组（可加 system prompt / 附加上下文 / 改写文本），默认 identity */
  transformInput?: (messages: Message[]) => Message[];
  runParameters?: RunAgentParameters;
  /** 钩子 */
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

  // chats 的统一访问层：受控取 controlledChats，半受控取 internalChats
  const chats = isControlled ? controlledChats : internalChats;

  // chats 的最新值影子 ref——用于在事件回调闭包中拿到最新 chats（避免受控模式闭包过期）
  const chatsRef = useRef<SemiChats>(chats);
  useEffect(() => {
    chatsRef.current = chats;
  });

  // 统一更新 chats（受控→回调上抛；半受控→setInternalChats + onMessagesChange）
  const updateChats = useCallback(
    (updater: (prev: NonNullable<SemiChats>) => NonNullable<SemiChats>) => {
      const prev = chatsRef.current ?? [];
      const next = updater(prev);
      // 同步影子 ref，保证连续多次更新基于最新值
      chatsRef.current = next;
      if (isControlled) {
        onChatsChange?.(next);
      } else {
        setInternalChats(next);
        onMessagesChange?.(next);
      }
    },
    [isControlled, onChatsChange, onMessagesChange],
  );

  const updateRunState = useCallback(
    (state: AgUiChatRunState) => {
      setRunState(state);
      onRunStateChange?.(state);
    },
    [onRunStateChange],
  );

  // ── AgentSubscriber 构建 ──

  /**
   * 构建 AgentSubscriber，在 runAgent 调用时传入。
   * 每个回调将事件经 adapter 转换后更新 chats。
   */
  const buildSubscriber = useCallback((): AgentSubscriber => {
    return {
      // 运行开始：追加助手占位消息
      onRunStartedEvent() {
        const placeholder = createAssistantPlaceholder();
        assistantMessageIdRef.current = placeholder.id;
        updateChats((prev) => [...prev, placeholder]);
        setGenerating(true);
        updateRunState('running');
      },

      // 文本增量：更新占位消息的文本块（增量替换，保证一条消息内只有一个文本块）
      onTextMessageContentEvent({ textMessageBuffer }) {
        const msgId = assistantMessageIdRef.current;
        if (!msgId) return;
        const newItem = buildTextContentItem(textMessageBuffer);
        updateChats((prev) =>
          prev.map((m) =>
            m.id === msgId ? replaceLastContentItemOfType(m, 'message', newItem) : m,
          ),
        );
      },

      // 工具调用结束：追加 CustomToolCall
      onToolCallEndEvent({ event, toolCallName, toolCallArgs }) {
        const msgId = assistantMessageIdRef.current;
        if (!msgId) return;
        const toolCallId = event.toolCallId;
        const item = buildToolCallContentItem(toolCallId, toolCallName, toolCallArgs);
        updateChats((prev) =>
          prev.map((m) => (m.id === msgId ? appendContentItem(m, item) : m)),
        );
      },

      // 工具结果：更新已有 CustomToolCall 的 result
      onToolCallResultEvent({ event }) {
        const msgId = assistantMessageIdRef.current;
        if (!msgId) return;
        const { toolCallId, content: result } = event;
        updateChats((prev) =>
          prev.map((m) => {
            if (m.id !== msgId || !Array.isArray(m.content)) return m;
            const content = m.content as SemiContentItem[];
            // 用 in 守卫收窄到含 call_id 的工具调用项，避免访问联合类型上不存在的字段
            const nextContent = content.map((item) =>
              'call_id' in item && item.call_id === toolCallId
                ? withToolCallResult(item, result)
                : item,
            );
            return { ...m, content: nextContent };
          }),
        );
      },

      // 思考增量：更新 Reasoning 块
      onReasoningMessageContentEvent({ reasoningMessageBuffer }) {
        const msgId = assistantMessageIdRef.current;
        if (!msgId) return;
        const newItem = buildReasoningContentItem(reasoningMessageBuffer);
        updateChats((prev) =>
          prev.map((m) =>
            m.id === msgId ? replaceLastContentItemOfType(m, 'reasoning', newItem) : m,
          ),
        );
      },

      // 运行完成：占位消息置 completed
      onRunFinishedEvent() {
        const msgId = assistantMessageIdRef.current;
        if (msgId) {
          updateChats((prev) =>
            prev.map((m) => (m.id === msgId ? withStatus(m, 'completed') : m)),
          );
        }
        setGenerating(false);
        updateRunState('idle');
        assistantMessageIdRef.current = null;
      },

      // 运行出错：占位消息置 failed，上抛 onError
      onRunErrorEvent({ event }) {
        const msgId = assistantMessageIdRef.current;
        if (msgId) {
          updateChats((prev) =>
            prev.map((m) => (m.id === msgId ? withStatus(m, 'failed') : m)),
          );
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
        setSteps((prev) => [...prev, { stepName, isActive: true }]);
      },

      // 步骤完成：标记对应步骤为非活跃
      onStepFinishedEvent({ event }) {
        const stepName = 'stepName' in event ? event.stepName : undefined;
        setSteps((prev) =>
          prev.map((s) =>
            stepName && s.stepName === stepName ? { ...s, isActive: false } : s,
          ),
        );
      },
      // STATE_* / ACTIVITY_* / 其他事件：v1 不渲染（不报错）
    };
  }, [updateChats, updateRunState, onError]);

  // ── 动作 ──

  /**
   * 发送消息：追加用户消息 → runAgent。
   *
   * ag-ui 机制：用户输入先 push 到 agent.messages；runAgent 内部 prepareRunAgentInput
   * 会自动从 agent.messages 组装完整 RunAgentInput（含自动生成的 runId/threadId/state）。
   * runParameters 只承载 tools/context/forwardedProps/resume 等运行参数。
   */
  const sendMessage = useCallback(
    async (text: string) => {
      if (generating) return; // 防重入

      // 1. 追加用户消息到 Semi chats（用于显示）
      const userMsg = createUserMessage(text);
      updateChats((prev) => [...prev, userMsg]);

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
    },
    [
      generating,
      agent,
      transformInput,
      runParameters,
      buildSubscriber,
      updateChats,
      onError,
      updateRunState,
    ],
  );

  /** 停止生成：abortRun + 占位消息置 cancelled */
  const stopGenerate = useCallback(() => {
    agent.abortRun();
    const msgId = assistantMessageIdRef.current;
    if (msgId) {
      updateChats((prev) =>
        prev.map((m) => (m.id === msgId ? withStatus(m, 'cancelled') : m)),
      );
    }
    setGenerating(false);
    updateRunState('cancelled');
    assistantMessageIdRef.current = null;
  }, [agent, updateChats, updateRunState]);

  // ── 卸载清理 ──
  useEffect(() => {
    return () => {
      // 卸载时如果仍在 running，尝试 abort，避免 setState on unmounted
      if (agent.isRunning) {
        agent.abortRun();
      }
    };
  }, [agent]);

  return { chats, steps, generating, runState, sendMessage, stopGenerate };
}

export type { UseAgUiChatParams, UseAgUiChatReturn };
export { useAgUiChat };
