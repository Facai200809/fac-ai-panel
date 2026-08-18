// use-ag-ui-chat.ts
// 内部 hook：封装 ag-ui 事件订阅 → Semi chats 状态机（防御式增量模型，ADR-006 补充决策）。
// 管理消息列表、generating、runState，暴露 sendMessage / stopGenerate / resumeRun。
// 支持半受控（initialMessages）与完全受控（controlledChats + onChatsChange）两种模式。
// 事件 payload 类型来自 schemas/agent（组件侧不依赖 ag-ui 包，ADR-006 决策 2）。
import { useState, useRef, useCallback, useEffect } from 'react';
import type { AgentSubscriber, AgentMessage, RunAgentParameters } from '@/schemas/agent';
import type { ChatAgentSurface } from '@/schemas/agent';
import type { AIChatDialogueProps } from '@douyinfe/semi-ui/lib/es/aiChatDialogue/interface';

import type { AgUiChatRunState, StepRenderProps } from './types';
import type { ResumeEntry, ConversationStatus, ToolCallMessage } from '@/schemas/chat';
import {
  generateMessageId,
  createAssistantPlaceholder,
  createUserMessage,
  buildTextContentItem,
  appendToolCallToGroup,
  withToolCallResultInGroup,
  buildReasoningContentItem,
  findMessageWithContentItem,
  replaceContentItemById,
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
  agent: ChatAgentSurface; // 自建 ChatAgent 表面（两段式传输，ADR-006）
  /** 完全受控模式：传入则组件不自管 chats，所有变更经 onChatsChange 上抛 */
  controlledChats?: SemiChats;
  onChatsChange?: (chats: SemiChats) => void;
  /** 半受控模式初始消息 */
  initialMessages?: SemiChats;
  /** 发送前改写 agent messages 数组（可加 system prompt / 附加上下文 / 改写文本），默认 identity */
  transformInput?: (messages: AgentMessage[]) => AgentMessage[];
  runParameters?: RunAgentParameters;
  /**
   * 当前会话状态（后端 source of truth）。
   * 用于刷新恢复场景：RUN_FINISHED 事件丢失时，根据 status='waiting' 同步 runState。
   */
  conversationStatus?: ConversationStatus;
  /** 终态（success / error / cancelled）回调：pages 据此拉取该会话历史做权威刷新（补充决策 4）；waiting 不触发 */
  onRunFinished?: () => void;
  /** 外部历史同步：run 终态后 pages 适配的后端消息；引用变化时非受控模式整体替换内部 chats */
  syncedMessages?: SemiChats;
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
 * ag-ui 事件 → Semi chats 状态机 hook（防御式增量模型）。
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
    onRunFinished,
    syncedMessages,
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

  // 当前活跃 run（runId 守卫，以事件内 runId 为准——openapi 定案前端 runId 仅 hint，见步骤 06 设计要点 2）
  const activeRunIdRef = useRef<string | null>(null);
  // 当前助手占位消息 ID（RUN_STARTED 追加，后续事件更新此消息）
  const assistantMessageIdRef = useRef<string | null>(null);
  // 文本 / 思考累积 buffer（messageId → 累计内容；CONTENT 给原始 delta，累积职责上移 hook，ADR-006 负面后果消除）
  const textBuffersRef = useRef<Map<string, string>>(new Map());
  const reasoningBuffersRef = useRef<Map<string, string>>(new Map());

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

  // 兜底建助手消息（RUN_STARTED 可能已丢，如重连/attach 场景）→ 返回当前助手消息 ID（无则 null）
  const ensureAssistantMessage = useCallback((): string | null => {
    if (assistantMessageIdRef.current) return assistantMessageIdRef.current;
    const placeholder = createAssistantPlaceholder();
    assistantMessageIdRef.current = placeholder.id;
    updateChats((prev) => [...prev, placeholder]);
    return placeholder.id;
  }, [updateChats]);

  // ── AgentSubscriber 构建（防御式增量模型核心）──

  /**
   * 构建 AgentSubscriber，在 runAgent 调用时传入（也是挂载时被动订阅注册的同一实例，见挂载 effect）。
   * 每个回调将事件经 adapter 转换后更新 chats。
   */
  const buildSubscriber = useCallback((): AgentSubscriber => {
    return {
      // 运行开始：若尚未乐观插入占位消息（sendMessage/resumeRun 已插入）则追加助手占位消息
      onRunStartedEvent({ runId }) {
        activeRunIdRef.current = runId;
        if (!assistantMessageIdRef.current) {
          const placeholder = createAssistantPlaceholder();
          assistantMessageIdRef.current = placeholder.id;
          updateChats((prev) => [...prev, placeholder]);
        }
        setGenerating(true);
        updateRunState('running');
      },

      // 运行完成：占位消息置 completed，按 outcome 分支处理 interrupt（ADR-005 §1）
      onRunFinishedEvent({ runId, outcome }) {
        // runId 守卫：只认当前活跃 run（防止重连后上一个 run 的迟到收尾错误复位本轮状态）
        if (runId && activeRunIdRef.current && runId !== activeRunIdRef.current) return;
        const msgId = assistantMessageIdRef.current;
        // 占位消息置 completed（无论 success 还是 interrupt）
        if (msgId) {
          updateChats((prev) =>
            prev.map((m) => (m.id === msgId ? withStatus(m, 'completed') : m)),
          );
        }
        setGenerating(false);

        if (outcome.type === 'interrupt') {
          // ── interrupt 分支：进入 waiting，映射 AskUserMessage ──
          updateRunState('waiting');
          const askUserMsgs = (outcome.interrupts ?? [])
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
          // waiting 是暂停不是结束，不触发 onRunFinished（补充决策 4）
        } else {
          // ── success 分支：回到 idle + 终态刷新信号（补充决策 4）──
          updateRunState('idle');
          onRunFinished?.();
        }
        // 收尾清理（与 agent 层终态清 toolCalls 对称）
        activeRunIdRef.current = null;
        assistantMessageIdRef.current = null;
        textBuffersRef.current.clear();
        reasoningBuffersRef.current.clear();
      },

      // 运行出错：占位消息置 failed，上抛 onError + 终态刷新信号
      onRunErrorEvent({ runId, message }) {
        // runId 可选（协议 RunErrorEventSchema 仅保证 message/code）——缺失时直接放行
        if (runId && activeRunIdRef.current && runId !== activeRunIdRef.current) return;
        const msgId = assistantMessageIdRef.current;
        if (msgId) {
          updateChats((prev) =>
            prev.map((m) => (m.id === msgId ? withStatus(m, 'failed') : m)),
          );
        }
        setGenerating(false);
        onError?.(new Error(message ?? 'Run failed'));
        updateRunState('error');
        // 终态 error → 通知 pages 拉历史刷新（后端可能已落库部分内容）
        onRunFinished?.();
        activeRunIdRef.current = null;
        assistantMessageIdRef.current = null;
        textBuffersRef.current.clear();
        reasoningBuffersRef.current.clear();
      },

      // ── 文本：STARTED 建立内容项（携带 messageId）──
      onTextMessageStartedEvent({ messageId }) {
        ensureAssistantMessage(); // RUN_STARTED 可能已丢（重连）→ 兜底建助手消息
        const msgId = assistantMessageIdRef.current;
        if (!msgId) return;
        if (!textBuffersRef.current.has(messageId)) textBuffersRef.current.set(messageId, '');
        updateChats((prev) =>
          prev.map((m) =>
            m.id === msgId
              ? withSortedContent(replaceContentItemById(m, messageId, buildTextContentItem('', messageId)))
              : m,
          ),
        );
      },

      // ── 文本：delta 按 messageId 查找，找不到静默丢弃（补充决策核心）──
      onTextMessageContentEvent({ messageId, delta }) {
        const holder = findMessageWithContentItem(chatsRef.current ?? [], messageId);
        if (!holder) return; // 未收到过对应 START → 静默丢弃
        const next = (textBuffersRef.current.get(messageId) ?? '') + delta;
        textBuffersRef.current.set(messageId, next);
        updateChats((prev) =>
          prev.map((m) =>
            m.id === holder.id
              ? withSortedContent(replaceContentItemById(m, messageId, buildTextContentItem(next, messageId)))
              : m,
          ),
        );
      },

      // ── 文本：END 收尾（同上查找；若后端携带完整 buffer 则兜底替换补齐断线丢失）──
      onTextMessageEndEvent({ messageId, textMessageBuffer }) {
        const holder = findMessageWithContentItem(chatsRef.current ?? [], messageId);
        if (!holder) return; // 静默丢弃
        const final = textMessageBuffer ?? textBuffersRef.current.get(messageId) ?? '';
        textBuffersRef.current.delete(messageId);
        updateChats((prev) =>
          prev.map((m) =>
            m.id === holder.id
              ? withSortedContent(replaceContentItemById(m, messageId, buildTextContentItem(final, messageId)))
              : m,
          ),
        );
      },

      // ── 思考：与文本同构（reasoningBuffersRef + buildReasoningContentItem）──
      onReasoningMessageStartedEvent({ messageId }) {
        ensureAssistantMessage();
        const msgId = assistantMessageIdRef.current;
        if (!msgId) return;
        if (!reasoningBuffersRef.current.has(messageId)) reasoningBuffersRef.current.set(messageId, '');
        updateChats((prev) =>
          prev.map((m) =>
            m.id === msgId
              ? withSortedContent(replaceContentItemById(m, messageId, buildReasoningContentItem('', messageId)))
              : m,
          ),
        );
      },

      onReasoningMessageContentEvent({ messageId, delta }) {
        const holder = findMessageWithContentItem(chatsRef.current ?? [], messageId);
        if (!holder) return; // 静默丢弃
        const next = (reasoningBuffersRef.current.get(messageId) ?? '') + delta;
        reasoningBuffersRef.current.set(messageId, next);
        updateChats((prev) =>
          prev.map((m) =>
            m.id === holder.id
              ? withSortedContent(replaceContentItemById(m, messageId, buildReasoningContentItem(next, messageId)))
              : m,
          ),
        );
      },

      onReasoningMessageEndEvent({ messageId, reasoningMessageBuffer }) {
        const holder = findMessageWithContentItem(chatsRef.current ?? [], messageId);
        if (!holder) return; // 静默丢弃
        const final = reasoningMessageBuffer ?? reasoningBuffersRef.current.get(messageId) ?? '';
        reasoningBuffersRef.current.delete(messageId);
        updateChats((prev) =>
          prev.map((m) =>
            m.id === holder.id
              ? withSortedContent(replaceContentItemById(m, messageId, buildReasoningContentItem(final, messageId)))
              : m,
          ),
        );
      },

      // 工具调用结束：追加到 tool_call_group（appendToolCallToGroup 已按 toolCallId 去重）
      // 注意：toolCallName / toolCallArgs 由 agent 层累积补全后随 payload 送达（TOOL_CALL_ARGS 累积，
      // 见 services/chat-agent.ts），hook 不拼接参数片段，直接消费完整对象。
      onToolCallEndEvent({ toolCallId, toolCallName, toolCallArgs }) {
        const msgId = assistantMessageIdRef.current;
        if (!msgId) return; // 无活跃回合 → 丢弃（含孤儿 TOOL_CALL_END）
        updateChats((prev) =>
          prev.map((m) =>
            m.id === msgId ? withSortedContent(appendToolCallToGroup(m, toolCallId, toolCallName, toolCallArgs)) : m,
          ),
        );
      },

      // 工具结果：去 chats 找含该 toolCallId 的 tool_call/ask_user 项 → 命中回填，找不到静默丢弃
      // （孤儿 TOOL_CALL_RESULT——未收到过对应 TOOL_CALL_END/ask_user 卡片，重连/attach 场景防脏数据）
      onToolCallResultEvent({ toolCallId, content: result, isError }) {
        const holder = (chatsRef.current ?? []).find((m) =>
          Array.isArray(m.content) &&
          (m.content as SemiContentItem[]).some(
            (item) =>
              (item.type === 'tool_call_group' &&
                'children' in item &&
                (item as SemiContentItem & { children?: ToolCallMessage[] }).children?.some(
                  (tc) => tc.id === toolCallId,
                )) ||
              (item.type === 'ask_user' && 'id' in item && item.id === toolCallId),
          ),
        );
        if (!holder) return; // 静默丢弃
        updateChats((prev) =>
          prev.map((m) => {
            if (m.id !== holder.id || !Array.isArray(m.content)) return m;
            // tool_call_group：在 children 中匹配
            const updated = withToolCallResultInGroup(m, toolCallId, result, isError ?? false);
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

      // 步骤开始：推入活跃步骤
      onStepStartedEvent({ stepName }) {
        setSteps((prev) => [...prev, { stepName, isActive: true }]);
      },

      // 步骤完成：标记对应步骤为非活跃
      onStepFinishedEvent({ stepName }) {
        setSteps((prev) =>
          prev.map((s) =>
            stepName && s.stepName === stepName ? { ...s, isActive: false } : s,
          ),
        );
      },
      // STATE_* / ACTIVITY_* / 其他事件：v1 不渲染（不报错）
    };
  }, [updateChats, updateRunState, onError, onRunFinished, ensureAssistantMessage]);

  // ── 生命周期：挂载 attach + 被动订阅（attach 阶段实时回显，用户决策 2026-08-18）──

  // subscriber 最新值 ref：每渲染经 effect 同步（react-hooks/refs 禁止渲染期写 ref）。
  // buildSubscriber 依赖 onError/onRunFinished——页面若传内联回调（如 onError={(e) => Toast.error(e.message)}）
  // 会导致其每渲染变化，直接进「挂载 attach」effect deps 会让该 effect 每渲染重跑（dispose+connect 通道闪断）。
  // 改用 ref 同步 + attach effect 仅依赖 agent：通道只在 agent 变化（切会话重挂载 = 新 agent）时重建；
  // 无 deps 的同步 effect 先于 attach effect 执行（声明顺序），挂载时即拿到最新 subscriber。
  const subscriberRef = useRef<AgentSubscriber | null>(null);
  useEffect(() => {
    subscriberRef.current = buildSubscriber();
  });

  useEffect(() => {
    // 挂载：打开 GET 通道（attach 该会话事件流，含进行中 run）+ 注册被动 subscriber——
    // attach 期间到达的进行中 run 事件进入防御式增量模型（START 建项 / 孤儿 delta 丢弃 /
    // 终态 onRunFinished 拉历史收敛），不再在 agent 层整体丢弃。
    // 切会话经 key 重挂载 = 新 agent = 新通道。
    agent.connect();
    agent.setSubscriber(subscriberRef.current);
    return () => {
      agent.dispose(); // 卸载：关通道 + 清 subscriber（不 POST stop，run 继续后端执行）
    };
  }, [agent]);

  // 外部历史同步（补充决策 4）：引用变化 → 非受控模式整体替换内部 chats（终态已停流，无增量冲突）。
  // 这是「外部权威源（pages 适配的后端历史）→ 内部状态」的同步替换通道，引用变化即替换、
  // 引用不变（页面 memo 稳定）不动作——setState-in-effect 规则面向「可由渲染派生的本地状态」，
  // 此处语义是显式整体替换（终态收敛），不适用该建议，禁检理由充分。
  useEffect(() => {
    if (syncedMessages && !isControlled) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setInternalChats(syncedMessages);
    }
  }, [syncedMessages, isControlled]);

  // ── 动作 ──

  /**
   * 发送消息：追加用户消息 → runAgent（两段式下 Promise 解析于 POST 受理）。
   *
   * 用户输入先 push 到 agent.messages；runAgent 内部 buildRunAgentInput 从 agent.messages
   * 组装 openapi RunAgentInput（threadId/messages 必填、其余可空）。runParameters 只承载
   * tools/context/forwardedProps/resume 等运行参数。
   */
  const sendMessage = useCallback(
    async (text: string) => {
      if (generating || runState === 'waiting') return; // 防重入（waiting 态需先 resume）

      // 1. 追加用户消息到 Semi chats（用于显示）
      const userMsg = createUserMessage(text);
      updateChats((prev) => [...prev, userMsg]);

      // 2. 构造 user AgentMessage 并加入 agent（供 runAgent 内部组装 RunAgentInput）
      const agUserMessage: AgentMessage = {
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
        // 新增：POST 失败后无事件回补，手动把占位消息置 failed，避免残留 in_progress（设计要点 4）
        if (assistantMessageIdRef.current) {
          const msgId = assistantMessageIdRef.current;
          updateChats((prev) => prev.map((m) => (m.id === msgId ? withStatus(m, 'failed') : m)));
          assistantMessageIdRef.current = null;
        }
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
      // 清空 agent.messages 避免 MESSAGES_SNAPSHOT 残留的脏消息触发校验失败。
      agent.setMessages([]);
      const params: RunAgentParameters = { ...runParameters, resume: entries };
      try {
        await agent.runAgent(params, subscriber);
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        onError?.(error);
        updateRunState('error');
        setGenerating(false);
        if (assistantMessageIdRef.current) {
          const msgId = assistantMessageIdRef.current;
          updateChats((prev) => prev.map((m) => (m.id === msgId ? withStatus(m, 'failed') : m)));
          assistantMessageIdRef.current = null;
        }
      }
    },
    [runState, agent, runParameters, buildSubscriber, onError, updateRunState, updateChats],
  );

  /**
   * 停止生成：agent.abortRun()（POST /chat/stop，幂等，返回 ChatStopResponse）+ 按受理语义分支（ADR-025）：
   * - status === 'accepted' | 'noop'：置 cancelled + onRunFinished（终态 cancelled → 拉历史刷新）
   * - status === 'waiting_hint'：ask_user 挂起中，停止被后端拒绝——保持 waiting 态（不置 cancelled、
   *   不触发 onRunFinished），提示走 resume（ADR-025「挂起提示走 resume」与 ADR-005 衔接）
   * - 请求失败（abortRun 内部已静默归一为 { status: 'noop', message }，不 reject）：按 noop 处理
   *   （停止是 best-effort，本地先收口）
   */
  const stopGenerate = useCallback(() => {
    void (async () => {
      const resp = await agent.abortRun();
      if (resp.status === 'waiting_hint') {
        // 挂起提示走 resume：保持 waiting 态，不打断 ask_user 卡片
        return;
      }
      // accepted | noop → 置 cancelled + 终态刷新
      const msgId = assistantMessageIdRef.current;
      if (msgId) {
        updateChats((prev) =>
          prev.map((m) => (m.id === msgId ? withStatus(m, 'cancelled') : m)),
        );
      }
      setGenerating(false);
      updateRunState('cancelled');
      assistantMessageIdRef.current = null;
      textBuffersRef.current.clear();
      reasoningBuffersRef.current.clear();
      // 触发终态刷新前须先清 assistantMessageIdRef（置 cancelled 后），避免 pages 拉回历史时
      // 与本地 cancelled 态竞争——历史整体替换在后，以后端为准。
      onRunFinished?.();
    })();
  }, [agent, updateChats, updateRunState, onRunFinished]);

  return { chats, steps, generating, runState, sendMessage, stopGenerate, resumeRun };
}

export type { UseAgUiChatParams, UseAgUiChatReturn };
export { useAgUiChat };
