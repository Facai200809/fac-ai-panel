// use-ag-ui-chat.ts
// 内部 hook：封装 ag-ui 事件订阅 → Semi chats 状态机。
// 管理消息列表、generating、runState，暴露 sendMessage / stopGenerate。
// 支持半受控（initialMessages）与完全受控（controlledChats + onChatsChange）两种模式。
import { useState, useRef, useCallback, useEffect } from 'react';
import type { AbstractAgent, AgentSubscriber, Message, RunAgentParameters } from '@ag-ui/client';
import type { AIChatDialogueProps } from '@douyinfe/semi-ui/lib/es/aiChatDialogue/interface';

import type { AgUiChatRunState, StepRenderProps } from './types';
import type { ResumeEntry, ConversationStatus } from '@/schemas/chat';
import {
  generateMessageId,
  createAssistantPlaceholder,
  createUserMessage,
  buildTextContentItem,
  appendToolCallToGroup,
  withToolCallResultInGroup,
  buildReasoningContentItem,
  replaceLastContentItemOfType,
  withStatus,
  withSortedContent,
  interruptToAskUserMessage,
  isAskUserInterrupt,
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
  /**
   * 当前会话状态（后端 source of truth）。
   * 用于刷新恢复场景：RUN_FINISHED 事件丢失时，根据 status='waiting' 同步 runState。
   */
  conversationStatus?: ConversationStatus;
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
  /** resume 恢复中断 run（仅 waiting 态有效） */
  resumeRun: (entries: ResumeEntry[]) => Promise<void>;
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
    conversationStatus,
    onMessagesChange,
    onRunStateChange,
    onError,
  } = params;

  // ── 状态 ──
  const isControlled = controlledChats !== undefined;
  const [internalChats, setInternalChats] = useState<SemiChats>(initialMessages ?? []);
  const [generating, setGenerating] = useState(false);
  // lazy initializer：会话切换时组件经 key={conversationId} 重挂载，conversationStatus 在生命周期内稳定。
  // 挂载时若后端 status='waiting'（刷新恢复场景），直接初始化为 waiting，无需 effect 同步（避免 effect-setState 竞态）。
  const [runState, setRunState] = useState<AgUiChatRunState>(() =>
    conversationStatus === 'waiting' ? 'waiting' : 'idle',
  );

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
      // 运行开始：若尚未乐观插入占位消息（sendMessage/resumeRun 已插入）则追加助手占位消息
      onRunStartedEvent() {
        if (!assistantMessageIdRef.current) {
          const placeholder = createAssistantPlaceholder();
          assistantMessageIdRef.current = placeholder.id;
          updateChats((prev) => [...prev, placeholder]);
        }
        setGenerating(true);
        updateRunState('running');
      },

      // 文本增量：更新占位消息的文本块（增量替换，保证一条消息内只有一个文本块）。
      // 注意：ag-ui 的 TEXT_MESSAGE_CONTENT 回调收到的是「不含当前 delta」的 buffer（delta 在回调返回后才由 client 追加），
      // 最后一段 delta 只会在 TEXT_MESSAGE_END 中以完整 buffer 送达，故必须处理 END 事件补全。
      onTextMessageContentEvent({ textMessageBuffer }) {
        const msgId = assistantMessageIdRef.current;
        if (!msgId) return;
        const newItem = buildTextContentItem(textMessageBuffer);
        updateChats((prev) =>
          prev.map((m) =>
            m.id === msgId
              ? withSortedContent(replaceLastContentItemOfType(m, 'message', newItem))
              : m,
          ),
        );
      },

      // 文本收尾：TEXT_MESSAGE_END 携带最终完整 buffer，补上最后一段 delta
      onTextMessageEndEvent({ textMessageBuffer }) {
        const msgId = assistantMessageIdRef.current;
        if (!msgId) return;
        const newItem = buildTextContentItem(textMessageBuffer);
        updateChats((prev) =>
          prev.map((m) =>
            m.id === msgId
              ? withSortedContent(replaceLastContentItemOfType(m, 'message', newItem))
              : m,
          ),
        );
      },

      // 工具调用结束：追加到 tool_call_group
      onToolCallEndEvent({ event, toolCallName, toolCallArgs }) {
        const msgId = assistantMessageIdRef.current;
        if (!msgId) return;
        const toolCallId = event.toolCallId;
        updateChats((prev) =>
          prev.map((m) =>
            m.id === msgId
              ? withSortedContent(appendToolCallToGroup(m, toolCallId, toolCallName, toolCallArgs))
              : m,
          ),
        );
      },

      // 工具结果：更新 tool_call_group.children 或 ask_user 的 result
      onToolCallResultEvent({ event }) {
        const msgId = assistantMessageIdRef.current;
        if (!msgId) return;
        const { toolCallId, content: result } = event;
        updateChats((prev) =>
          prev.map((m) => {
            if (m.id !== msgId || !Array.isArray(m.content)) return m;
            // tool_call_group：在 children 中匹配
            const updated = withToolCallResultInGroup(m, toolCallId, result, false);
            // ask_user（中断卡片，ADR-005 §1）
            const content = updated.content as SemiContentItem[];
            const nextContent = content.map((item) => {
              if (item.type === 'ask_user' && 'id' in item && item.id === toolCallId) {
                return { ...item, result };
              }
              return item;
            });
            return { ...updated, content: nextContent };
          }),
        );
      },

      // 思考增量：更新 Reasoning 块（同样滞后一个 delta，见文本处理注释）
      onReasoningMessageContentEvent({ reasoningMessageBuffer }) {
        const msgId = assistantMessageIdRef.current;
        if (!msgId) return;
        const newItem = buildReasoningContentItem(reasoningMessageBuffer);
        updateChats((prev) =>
          prev.map((m) =>
            m.id === msgId
              ? withSortedContent(replaceLastContentItemOfType(m, 'reasoning', newItem))
              : m,
          ),
        );
      },

      // 思考收尾：REASONING_MESSAGE_END 携带最终完整 buffer，补上最后一段 delta
      onReasoningMessageEndEvent({ reasoningMessageBuffer }) {
        const msgId = assistantMessageIdRef.current;
        if (!msgId) return;
        const newItem = buildReasoningContentItem(reasoningMessageBuffer);
        updateChats((prev) =>
          prev.map((m) =>
            m.id === msgId
              ? withSortedContent(replaceLastContentItemOfType(m, 'reasoning', newItem))
              : m,
          ),
        );
      },

      // 运行完成：占位消息置 completed，按 outcome 分支处理 interrupt（ADR-005 §1）
      onRunFinishedEvent(params) {
        const msgId = assistantMessageIdRef.current;

        // 占位消息置 completed（无论 success 还是 interrupt）
        if (msgId) {
          updateChats((prev) =>
            prev.map((m) => (m.id === msgId ? withStatus(m, 'completed') : m)),
          );
        }
        setGenerating(false);

        if (params.outcome === 'interrupt') {
          // ── interrupt 分支：进入 waiting，映射 AskUserMessage ──
          updateRunState('waiting');
          const askUserMsgs = (params.interrupts ?? [])
            .filter(isAskUserInterrupt)
            .map(interruptToAskUserMessage);
          if (askUserMsgs.length > 0 && msgId) {
            // 追加 AskUserMessage 到当前占位消息的 content（排序后展示在文本之前）
            updateChats((prev) =>
              prev.map((m) => {
                if (m.id !== msgId) return m;
                const content = Array.isArray(m.content) ? m.content : [];
                return withSortedContent({ ...m, content: [...content, ...askUserMsgs] });
              }),
            );
          }
        } else {
          // ── success 分支：回到 idle ──
          updateRunState('idle');
        }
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
      if (generating || runState === 'waiting') return; // 防重入（waiting 态需先 resume）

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

      // ── 乐观更新：立即插入占位消息 + 进入 generating / running，不等后端 RUN_STARTED ──
      // 占位消息先于 RUN_STARTED 出现（loading 气泡立即展示）；RUN_STARTED 检测到已有占位后不再重复插入。
      // 同时驱动主输入框立即清空（Semi clearContentOnGenerating）+ loading/stop 交互，消除「回车后几秒无反馈」的卡顿感。
      const placeholder = createAssistantPlaceholder();
      assistantMessageIdRef.current = placeholder.id;
      updateChats((prev) => [...prev, placeholder]);
      setGenerating(true);
      updateRunState('running');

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
      runState,
      agent,
      transformInput,
      runParameters,
      buildSubscriber,
      updateChats,
      onError,
      updateRunState,
    ],
  );

  /**
   * resume 恢复 run：构造 ResumeEntry[] 合并进 runParameters 经 agent.runAgent 发送。
   * 由 AskUserCard 提交触发。仅 runState='waiting' 时有效。
   * resume 由组件内部状态机注入，叠加在 pages 提供的 runParameters（tools/context/forwardedProps）之上（ADR-005 §2）。
   */
  const resumeRun = useCallback(
    async (entries: ResumeEntry[]) => {
      if (runState !== 'waiting') {
        return; // 非 waiting 态不执行
      }

      // ── 乐观回填：将 entries 答案写入 chats 中对应的 AskUserMessage.result ──
      // 使 AskUserCard 立即变「已选态」（disabled，展示已填内容），不再依赖后续 TOOL_CALL_RESULT 事件驱动，
      // 防止手快用户在等待期间重复提交。multi_select 的 string[] 用 JSON.stringify 落库（卡片解析兼容）。
      updateChats((prev) =>
        prev.map((m) => {
          if (!Array.isArray(m.content)) return m;
          const nextContent = m.content.map((item) => {
            if (item.type !== 'ask_user' || !('id' in item)) return item;
            const entry = entries.find((e) => e.interruptId === item.id);
            if (!entry || entry.status !== 'resolved' || !entry.payload) return item;
            const result = Array.isArray(entry.payload)
              ? JSON.stringify(entry.payload)
              : entry.payload;
            return { ...item, result };
          });
          return { ...m, content: nextContent };
        }),
      );

      // ── 乐观更新：立即插入占位消息 + 进入 generating / running，不等后端 RUN_STARTED ──
      // 占位消息先于 RUN_STARTED 出现（loading 气泡立即展示）；同时驱动 AskUserCard 立即置灰（submitting）+ 主输入框 loading/stop。
      const placeholder = createAssistantPlaceholder();
      assistantMessageIdRef.current = placeholder.id;
      updateChats((prev) => [...prev, placeholder]);
      setGenerating(true);
      updateRunState('running');

      const subscriber = buildSubscriber();
      // resume 模式 messages 可为空（spec/chat.md）；后端经 threadId 重建上下文。
      // 清空 agent.messages 避免 MESSAGES_SNAPSHOT 残留的脏消息（如缺 toolCallId 的 tool 消息）触发 Zod 校验失败。
      agent.setMessages([]);
      const params = { ...runParameters, resume: entries };
      try {
        await agent.runAgent(params, subscriber);
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        onError?.(error);
        updateRunState('error');
        setGenerating(false);
      }
    },
    [runState, agent, runParameters, buildSubscriber, onError, updateRunState, updateChats],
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

  return { chats, steps, generating, runState, sendMessage, stopGenerate, resumeRun };
}

export type { UseAgUiChatParams, UseAgUiChatReturn };
export { useAgUiChat };
