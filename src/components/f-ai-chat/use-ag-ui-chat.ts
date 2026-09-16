// use-ag-ui-chat.ts
// 内部 hook：封装两段式事件订阅（ChatAgent subscriber）→ Semi chats 状态机（防御式增量模型）。
// 管理消息列表、generating、runState，暴露 sendMessage / stopGenerate / resumeRun。
// 支持半受控（initialMessages）与完全受控（controlledChats + onChatsChange）两种模式。
// 防御机制（ADR-006 补充决策）：delta/END 一律先按 messageId 在 chats 中查找命中项，
// 未命中（未收到过对应 START，多见于断线重连后孤儿增量）→ 静默丢弃，不报错不建脏数据。
// 例外（tool_call 时序乱序防护）：TOOL_CALL_END / TOOL_CALL_RESULT 无主（对应 START 未到达，
// 或尚无活跃回合）时**不丢弃**——先按 toolCallId 挂起缓存，待 START 到达后在
// onToolCallStartedEvent 中配对合入 chats；run 终态时随 resetRunContext 一并清空。
// 内容项顺序（ADR-017）：一律保持**插入序**（= 事件到达序），不按 type 重排。工具调用与思考过程
// 据此自然穿插在正文文本之间；按 id 命中即原位替换（下标不动），未命中才追加到末尾。
import { useState, useRef, useCallback, useEffect } from 'react';
import type { AgentSubscriber, AgentMessage, RunAgentParameters } from '@/schemas/agent';
import type { ChatAgentSurface } from '@/schemas/agent';
import type { AIChatDialogueProps } from '@douyinfe/semi-ui/lib/es/aiChatDialogue/interface';

import type { AgUiChatRunState, StepRenderProps } from './types';
import type { ResumeEntry, ConversationStatus, UploadFileResponse } from '@/schemas/chat';
import type { ChatAttachmentInput } from './types';
import {
  generateMessageId,
  createAssistantPlaceholder,
  createUserMessage,
  createUserMessageWithFiles,
  buildTextContentItem,
  upsertToolCall,
  resolveToolCallArgs,
  upsertReasoningRounds,
  withUpsertArtifact,
  withStatus,
  mergeSyncedChats,
  interruptToAskUserMessage,
  isAskUserInterrupt,
  findMessageWithContentItem,
  replaceContentItemById,
} from './ag-ui-adapter';
import type { SemiContentItem } from './ag-ui-adapter';

// ════════════════════════════════════════════
// hook 参数与返回值类型
// ════════════════════════════════════════════

/** Semi chats 列表类型（Message[] | undefined） */
type SemiChats = AIChatDialogueProps['chats'];

interface UseAgUiChatParams {
  agent: ChatAgentSurface;
  /**
   * 受控会话 id（ADR-014：组件不再经 React key 重挂载，改由本字段驱动 agent.attach 与内部画布重置）。
   * null = 草稿；「草稿确认」（null→id）不重置公告流式内容，「真实切换」（id→id' 或 id→null）才重置。
   */
  conversationId?: string | null;
  /** 完全受控模式：传入则组件不自管 chats，所有变更经 onChatsChange 上抛 */
  controlledChats?: SemiChats;
  onChatsChange?: (chats: SemiChats) => void;
  /** 半受控模式初始消息 */
  initialMessages?: SemiChats;
  /** 发送前改写 agent.messages 数组（可加 system prompt / 附加上下文 / 改写文本），默认 identity */
  transformInput?: (messages: AgentMessage[]) => AgentMessage[];
  /** 用户文件上传回调（pages 注入）：发送挂起附件 / 续聊 attach 上传时调用，返回 workspace 相对路径（file 块 path 用） */
  uploadFile?: (conversationId: string, file: File) => Promise<UploadFileResponse>;
  runParameters?: RunAgentParameters;
  /**
   * 当前会话状态（后端 source of truth）。
   * 用于刷新恢复场景：RUN_FINISHED 事件丢失时，根据 status='waiting' 同步 runState。
   */
  conversationStatus?: ConversationStatus;
  /**
   * run 终态（success / error / cancelled）回调：pages 据此拉取该会话历史做权威刷新（补充决策 4）。
   * waiting（ask_user 中断，pause 非 end）不触发；POST 受理失败（run 未开始）也不触发。
   */
  onRunFinished?: () => void;
  /**
   * 外部历史同步：run 终态后 pages 适配的后端消息。
   * 引用变化时非受控模式整体替换内部 chats（终态已停流，无增量冲突）。
   */
  syncedMessages?: SemiChats;
  /** 钩子 */
  onMessagesChange?: (messages: SemiChats) => void;
  onRunStateChange?: (state: AgUiChatRunState) => void;
  onError?: (error: Error) => void;
  /**
   * run 开始（RUN_STARTED 事件）回调：pages 据此同步会话列表 status（发起 / resume 后其 status 置 running）。
   */
  onRunStarted?: () => void;
}

interface UseAgUiChatReturn {
  // 渲染数据
  chats: SemiChats;
  steps: StepRenderProps[];
  generating: boolean;
  runState: AgUiChatRunState;
  // 动作
  sendMessage: (text: string, attachments?: ChatAttachmentInput[]) => Promise<void>;
  stopGenerate: () => Promise<void>;
  /** resume 恢复中断 run（仅 waiting 态有效） */
  resumeRun: (entries: ResumeEntry[]) => Promise<void>;
}

// ════════════════════════════════════════════
// hook 实现
// ════════════════════════════════════════════

/**
 * 两段式事件 → Semi chats 状态机 hook。
 * 内部使用，不对外导出（仅 index.tsx 使用）。
 */
function useAgUiChat(params: UseAgUiChatParams): UseAgUiChatReturn {
  const {
    agent,
    conversationId,
    controlledChats,
    onChatsChange,
    initialMessages,
    transformInput,
    runParameters,
    uploadFile,
    conversationStatus,
    onRunFinished,
    syncedMessages,
    onMessagesChange,
    onRunStateChange,
    onError,
    onRunStarted,
  } = params;

  // ── 状态 ──
  const isControlled = controlledChats !== undefined;
  const [internalChats, setInternalChats] = useState<SemiChats>(initialMessages ?? []);
  // lazy initializer：会话切换时组件经 key={conversationId} 重挂载，conversationStatus 在生命周期内稳定。
  // 后端状态语义：waiting 与 running 均视为「会话未处于可自由发送态」（generating=true，锁定输入框）；
  // active 只是初始状态，不锁定。据此在挂载时直接初始化 generating 与 runState，无需 effect 同步（避免 effect-setState 竞态）。
  const generatingInitial = conversationStatus === 'waiting' || conversationStatus === 'running';
  const [generating, setGenerating] = useState(generatingInitial);
  const [runState, setRunState] = useState<AgUiChatRunState>(() =>
    conversationStatus === 'waiting' ? 'waiting' : generatingInitial ? 'running' : 'idle',
  );
  // 已挂接会话（ADR-014）：用于区分「真实切换」（重置内部画布）与「草稿确认」（保留流式）
  const mountedConvRef = useRef<string | null>(conversationId ?? null);

  // ── 内部运行上下文 refs（run 级，POST 受理 / 终态时重置）──
  // 当前活跃 run（runId 守卫：防止重连后上一 run 的迟到收尾错误复位本轮状态）
  const activeRunIdRef = useRef<string | null>(null);
  // 当前回合助手占位消息 ID（RUN_STARTED / 乐观插入时确立，终态后清空）
  const assistantMessageIdRef = useRef<string | null>(null);
  // text / reasoning 增量 buffer（messageId → 累计文本；CONTENT 给原始 delta，累积职责在此）
  const textBuffersRef = useRef<Map<string, string>>(new Map());
  const reasoningBuffersRef = useRef<Map<string, string>>(new Map());
  // reasoning 块出现顺序（messageId 列表）：保证各轮独立思考项按起始顺序落位（不聚合、无 count，ADR-016）
  const reasoningOrderRef = useRef<string[]>([]);
  // 工具入参 delta 缓冲（toolCallId → 累计 JSON 片段）：仅作 TOOL_CALL_END 未带 args 时的兜底
  const toolArgsBuffersRef = useRef<Map<string, string>>(new Map());
  // 已丢弃的工具调用 id（finish 收尾信号）：仅 START 携带 name，识别后登记 id，
  // 供后续 TOOL_CALL_ARGS/END/RESULT 按 id 兜底丢弃（END 往往不带 name，否则会误建空名工具卡）
  const discardedToolCallIdsRef = useRef<Set<string>>(new Set());
  // ── 无主事件挂起队列（tool_call 时序乱序防护）──
  // TOOL_CALL_END / TOOL_CALL_RESULT 先于对应 TOOL_CALL_START 到达（断线重连事件重放、
  // 通道乱序）时，不丢不渲染：先按 toolCallId 缓存，待 START 到达后在 onToolCallStartedEvent
  // 中配对合入 chats；run 终态（resetRunContext）时一并清空，避免跨 run 残留。
  const pendingToolCallEndsRef = useRef<Map<string, { toolCallName: string; args: Record<string, unknown> }>>(
    new Map(),
  );
  const pendingToolCallResultsRef = useRef<Map<string, { content: string; isError?: boolean }>>(new Map());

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

  /** 确保存在当前回合助手占位消息（RUN_STARTED 丢失时兜底，如断线重连后孤儿 START） */
  const ensureAssistantMessage = useCallback(() => {
    if (assistantMessageIdRef.current) return;
    const placeholder = createAssistantPlaceholder();
    assistantMessageIdRef.current = placeholder.id;
    updateChats((prev) => [...prev, placeholder]);
  }, [updateChats]);

  /** 清空当前 run 上下文（终态 / 停止 / POST 失败后调用） */
  const resetRunContext = useCallback(() => {
    activeRunIdRef.current = null;
    assistantMessageIdRef.current = null;
    textBuffersRef.current.clear();
    reasoningBuffersRef.current.clear();
    reasoningOrderRef.current = [];
    toolArgsBuffersRef.current.clear();
    discardedToolCallIdsRef.current.clear();
    pendingToolCallEndsRef.current.clear();
    pendingToolCallResultsRef.current.clear();
  }, []);

  // ── AgentSubscriber 构建 ──

  /**
   * 构建 AgentSubscriber，在 runAgent 调用时传入。
   * 每个回调将事件经 adapter 转换后更新 chats；增量事件走「按 messageId 查找 → 未命中静默丢弃」防御路径。
   */
  const buildSubscriber = useCallback((): AgentSubscriber => {
    return {
      // 运行开始：确立活跃 runId + 助手占位消息
      onRunStartedEvent({ runId }) {
        activeRunIdRef.current = runId;
        ensureAssistantMessage();
        setGenerating(true);
        updateRunState('running');
        onRunStarted?.(); // 通知 pages 同步会话列表 status（发起 / resume 后置 running）
      },

      // 运行完成：占位消息置 completed，按 outcome 分支（interrupt → waiting；success → idle + onRunFinished）
      onRunFinishedEvent({ runId, outcome }) {
        if (runId && activeRunIdRef.current && runId !== activeRunIdRef.current) return; // runId 守卫
        const msgId = assistantMessageIdRef.current;
        if (msgId) {
          updateChats((prev) => prev.map((m) => (m.id === msgId ? withStatus(m, 'completed') : m)));
        }
        setGenerating(false);

        if (outcome.type === 'interrupt') {
          // ── interrupt 分支：进入 waiting，映射 AskUserMessage ──
          updateRunState('waiting');
          const askUserMsgs = (outcome.interrupts ?? [])
            .filter(isAskUserInterrupt)
            .map(interruptToAskUserMessage);
          if (askUserMsgs.length > 0 && msgId) {
            updateChats((prev) =>
              prev.map((m) => {
                if (m.id !== msgId) return m;
                const content = Array.isArray(m.content) ? m.content : [];
                return { ...m, content: [...content, ...askUserMsgs] };
              }),
            );
          }
        } else {
          // ── success 分支：回到 idle，通知 pages 拉历史刷新 ──
          updateRunState('idle');
          onRunFinished?.();
        }
        resetRunContext();
      },

      // 运行出错：占位消息置 failed，上抛 onError，并通知 pages 拉历史（backend 可能已落库部分内容）
      onRunErrorEvent({ runId, message }) {
        if (runId && activeRunIdRef.current && runId !== activeRunIdRef.current) return; // runId 守卫
        const msgId = assistantMessageIdRef.current;
        if (msgId) {
          updateChats((prev) => prev.map((m) => (m.id === msgId ? withStatus(m, 'failed') : m)));
        }
        setGenerating(false);
        onError?.(new Error(message ?? 'Run failed'));
        updateRunState('error');
        onRunFinished?.();
        resetRunContext();
      },

      // 文本 STARTED：建内容项（携带 messageId 作查找键）
      onTextMessageStartedEvent({ messageId }) {
        ensureAssistantMessage(); // RUN_STARTED 可能已丢（断线）→ 兜底建助手消息
        const msgId = assistantMessageIdRef.current;
        if (!msgId) return;
        if (!textBuffersRef.current.has(messageId)) textBuffersRef.current.set(messageId, '');
        updateChats((prev) =>
          prev.map((m) =>
            m.id === msgId
              ? replaceContentItemById(m, messageId, buildTextContentItem('', messageId))
              : m,
          ),
        );
      },

      // 文本 delta：按 messageId 查找命中项，未找到（孤儿 delta）→ 静默丢弃
      onTextMessageContentEvent({ messageId, delta }) {
        const holder = findMessageWithContentItem(chatsRef.current ?? [], messageId);
        if (!holder) return; // 未收到过对应 START → 丢弃
        const next = (textBuffersRef.current.get(messageId) ?? '') + delta;
        textBuffersRef.current.set(messageId, next);
        updateChats((prev) =>
          prev.map((m) =>
            m.id === holder.id
              ? replaceContentItemById(m, messageId, buildTextContentItem(next, messageId))
              : m,
          ),
        );
      },

      // 文本 END：收尾（缓冲兜底替换；断线丢失的 delta 由后端携带的完整 buffer 部分补救）
      onTextMessageEndEvent({ messageId, textMessageBuffer }) {
        const holder = findMessageWithContentItem(chatsRef.current ?? [], messageId);
        if (!holder) return; // 静默丢弃
        const final = textMessageBuffer ?? textBuffersRef.current.get(messageId) ?? '';
        textBuffersRef.current.delete(messageId);
        updateChats((prev) =>
          prev.map((m) =>
            m.id === holder.id
              ? replaceContentItemById(m, messageId, buildTextContentItem(final, messageId))
              : m,
          ),
        );
      },

      // 思考 STARTED：登记本轮 buffer + 顺序；将各轮思考各自平铺为独立 reasoning 项
      onReasoningMessageStartedEvent({ messageId }) {
        ensureAssistantMessage();
        const msgId = assistantMessageIdRef.current;
        if (!msgId) return;
        if (!reasoningBuffersRef.current.has(messageId)) {
          reasoningBuffersRef.current.set(messageId, '');
          reasoningOrderRef.current.push(messageId);
        }
        const rounds = reasoningOrderRef.current.map((id) => ({ id, text: reasoningBuffersRef.current.get(id) ?? '' }));
        updateChats((prev) =>
          prev.map((m) => (m.id === msgId ? upsertReasoningRounds(m, rounds) : m)),
        );
      },

      // 思考 delta：累计到对应轮次 buffer，再整体重写各轮独立思考项
      onReasoningMessageContentEvent({ messageId, delta }) {
        const msgId = assistantMessageIdRef.current;
        if (!msgId) return; // 无活跃回合 → 丢弃（含孤儿 REASONING_CONTENT）
        const next = (reasoningBuffersRef.current.get(messageId) ?? '') + delta;
        reasoningBuffersRef.current.set(messageId, next);
        const rounds = reasoningOrderRef.current.map((id) => ({ id, text: reasoningBuffersRef.current.get(id) ?? '' }));
        updateChats((prev) =>
          prev.map((m) => (m.id === msgId ? upsertReasoningRounds(m, rounds) : m)),
        );
      },

      // 思考 END：缓冲兜底替换（断线丢失的 delta 由后端携带的完整 buffer 部分补救）
      onReasoningMessageEndEvent({ messageId, reasoningMessageBuffer }) {
        const msgId = assistantMessageIdRef.current;
        if (!msgId) return;
        const final = reasoningMessageBuffer ?? reasoningBuffersRef.current.get(messageId) ?? '';
        // 保留 buffer（勿 delete）：独立思考项需持续引用该轮文本直到 run 终态清空
        reasoningBuffersRef.current.set(messageId, final);
        const rounds = reasoningOrderRef.current.map((id) => ({ id, text: reasoningBuffersRef.current.get(id) ?? '' }));
        updateChats((prev) =>
          prev.map((m) => (m.id === msgId ? upsertReasoningRounds(m, rounds) : m)),
        );
      },

      // 工具调用开始：立即建项（尚无 result → loading 状态）。name 用 START 携带名；
      // args 由后续 TOOL_CALL_END 合并更新（START 帧通常不携带完整 args）。
      onToolCallStartedEvent({ toolCallId, toolCallName }) {
        const msgId = assistantMessageIdRef.current;
        if (!msgId) return; // 无活跃回合 → 丢弃（含孤儿 TOOL_CALL_START）
        // finish：AF 内部收尾信号工具，与 ask_user 同理单独提取——不建项、直接丢弃。
        // 仅 START 携带 name，故登记其 id，供后续 ARGS/END/RESULT 按 id 兜底丢弃（防 END 空名误建）
        if (toolCallName === 'finish') {
          discardedToolCallIdsRef.current.add(toolCallId);
          return;
        }
        // ── 挂起配对：此前先到的孤儿 END/RESULT（无主挂起队列）此刻合入并清挂起 ──
        // START 往往先到，pendingEnd/pendingResult 通常为空；仅在乱序/重放场景命中。
        const pendingEnd = pendingToolCallEndsRef.current.get(toolCallId);
        const pendingResult = pendingToolCallResultsRef.current.get(toolCallId);
        updateChats((prev) =>
          prev.map((m) =>
            m.id === msgId
              ? upsertToolCall(m, {
                  id: toolCallId,
                  type: 'tool_call',
                  name: toolCallName ?? pendingEnd?.toolCallName ?? '',
                  args: pendingEnd?.args ?? {},
                  ...(pendingResult
                    ? { result: pendingResult.content, is_error: pendingResult.isError === true }
                    : {}),
                })
              : m,
          ),
        );
        if (pendingEnd) pendingToolCallEndsRef.current.delete(toolCallId);
        if (pendingResult) pendingToolCallResultsRef.current.delete(toolCallId);
      },

      // 工具入参增量：只累积进缓冲，不即时写入 chats。
      // 半截 JSON 无法渲染，工具项的 args 统一在 TOOL_CALL_END 落一次（与 reasoning 逐片可渲染的语义不同）。
      onToolCallArgsEvent({ toolCallId, delta }) {
        if (discardedToolCallIdsRef.current.has(toolCallId)) return; // finish 入参增量不累积
        toolArgsBuffersRef.current.set(
          toolCallId,
          (toolArgsBuffersRef.current.get(toolCallId) ?? '') + delta,
        );
      },

      // 工具调用结束：追加/原位更新到当前回合为独立 tool_call 项（upsertToolCall 已按 toolCallId 幂等化）。
      // args 取值走 resolveToolCallArgs：END 携带的完整值优先，缺失时回退 delta 缓冲（ADR-016 决策 2）。
      onToolCallEndEvent({ toolCallId, toolCallName, toolCallArgs }) {
        const msgId = assistantMessageIdRef.current;
        const bufferedDelta = toolArgsBuffersRef.current.get(toolCallId);
        toolArgsBuffersRef.current.delete(toolCallId); // 用完即清，避免跨 run 残留
        // finish：END 往往不带 name（此时 name 为空串），故按 START 登记的 id 兜底丢弃；
        // name 命中作双保险（覆盖 START 遗失、仅 END 抵达的重连场景）
        if (toolCallName === 'finish' || discardedToolCallIdsRef.current.has(toolCallId)) {
          discardedToolCallIdsRef.current.delete(toolCallId);
          return;
        }
        const args = resolveToolCallArgs(toolCallArgs, bufferedDelta);
        // ── 无主 END：无活跃回合，或 chats 中尚无该 tool_call 项（START 未到达）→ 挂起 ──
        // 不丢不渲染，待对应 START 到达时在 onToolCallStartedEvent 配对合入 chats。
        const holder = msgId
          ? findMessageWithContentItem(chatsRef.current ?? [], toolCallId)
          : undefined;
        if (!holder) {
          pendingToolCallEndsRef.current.set(toolCallId, { toolCallName, args });
          return;
        }
        updateChats((prev) =>
          prev.map((m) =>
            m.id === msgId
              ? upsertToolCall(m, { id: toolCallId, type: 'tool_call', name: toolCallName, args })
              : m,
          ),
        );
      },

      // 工具结果：在 chats 中找含 toolCallId 的顶层内容项（tool_call / ask_user）→ 无则挂起。
      // 不再有 group.children 结构，工具项与 ask_user 均在消息 content 顶层。
      onToolCallResultEvent({ toolCallId, content, isError }) {
        if (discardedToolCallIdsRef.current.has(toolCallId)) return; // finish 结果不回填
        const holder = (chatsRef.current ?? []).find((m) =>
          Array.isArray(m.content) &&
          (m.content as SemiContentItem[]).some((item) => item?.id === toolCallId),
        );
        if (!holder) {
          // ── 无主 RESULT：对应 START 尚未到达（乱序/重放）→ 挂起，不丢不渲染 ──
          // 待 START 到达时在 onToolCallStartedEvent 配对回填；run 终态随 resetRunContext 清空。
          pendingToolCallResultsRef.current.set(toolCallId, { content, isError });
          return;
        }
        updateChats((prev) =>
          prev.map((m) => {
            if (m.id !== holder.id || !Array.isArray(m.content)) return m;
            // tool_call：回填 result + is_error；ask_user（中断卡片，ADR-005 §1）：回填 result
            const contentItems = m.content.map((item) => {
              if (item?.id !== toolCallId) return item;
              if ((item as { type?: string }).type === 'tool_call') {
                return { ...item, result: content, is_error: isError === true };
              }
              if (item.type === 'ask_user') {
                return { ...item, result: content };
              }
              return item;
            });
            return { ...m, content: contentItems };
          }),
        );
      },

      // 步骤开始：推入活跃步骤
      onStepStartedEvent({ stepName }) {
        setSteps((prev) => [...prev, { stepName: stepName ?? '步骤', isActive: true }]);
      },

      // 步骤完成：标记对应步骤为非活跃
      onStepFinishedEvent({ stepName }) {
        if (!stepName) return;
        setSteps((prev) =>
          prev.map((s) => (s.stepName === stepName ? { ...s, isActive: false } : s)),
        );
      },

      // 产物更新（artifact-updated）：按 path 在当前回合助手消息的 artifact 内容项中 upsert，
      // 命中更新 size，未命中追加新产物（withUpsertArtifact 纯函数实现）。无活跃回合 → 静默丢弃。
      onArtifactUpdatedEvent({ artifact }) {
        const msgId = assistantMessageIdRef.current;
        if (!msgId) return; // 无活跃回合 → 丢弃（含孤儿 ARTIFACT_UPDATED）
        updateChats((prev) =>
          prev.map((m) => (m.id === msgId ? withUpsertArtifact(m, artifact) : m)),
        );
      },
      // STATE_* / ACTIVITY_* / 其他事件：v1 不渲染（不报错）
    };
  }, [updateChats, updateRunState, onError, onRunFinished, onRunStarted, ensureAssistantMessage, resetRunContext]);

  // ── 生命周期（ADR-014：受控 conversationId 驱动 agent.attach + 内部画布重置）──
  // 切换会话不再经 React key 重挂载；改为 effect 监听 conversationId：
  // - agent.attach(conversationId)：真实会话开/重开通道，草稿关闭通道；
  // - 「真实切换」（脱离原有真实会话）重置内部画布与 run 状态；
  // - 「草稿确认」（null→id）不重置，保住正在流式的公告内容（根治 bug1 闪空态）。
  // 卸载：dispose 关闭通道 + 清 subscriber（不 POST stop，run 继续后端执行，用户可刷新回来）。
  useEffect(() => {
    agent.attach(conversationId ?? null);
    const prev = mountedConvRef.current;
    mountedConvRef.current = conversationId ?? null;
    const isGenerating = conversationStatus === 'waiting' || conversationStatus === 'running';
    if (prev !== null && prev !== (conversationId ?? null)) {
      setInternalChats([]);
      setSteps([]);
      activeRunIdRef.current = null;
      assistantMessageIdRef.current = null;
      textBuffersRef.current.clear();
      reasoningBuffersRef.current.clear();
      reasoningOrderRef.current = [];
      toolArgsBuffersRef.current.clear();
      discardedToolCallIdsRef.current.clear();
      pendingToolCallEndsRef.current.clear();
      pendingToolCallResultsRef.current.clear();
      setGenerating(isGenerating);
      setRunState(conversationStatus === 'waiting' ? 'waiting' : isGenerating ? 'running' : 'idle');
    }
    // 续接进行中 run（当前会话 generating：running / waiting）：挂 subscriber 消费后续事件，
    // 而**不** POST 新 run。attach 仅开通道不挂 subscriber，会让进行中 run 的事件在 agent.dispatch
    // 处被 `subscriber 为 null` 静默丢弃 → 刷新 / 切换页面后消息断流、看不了进度（ADR-006 续接语义）。
    if (conversationId && isGenerating) {
      agent.catchUp(buildSubscriber());
    }
  }, [agent, conversationId, conversationStatus, buildSubscriber]);

  // 卸载：关闭通道 + 清订阅者
  useEffect(() => {
    return () => {
      agent.dispose();
    };
  }, [agent]);

  // ── 外部历史同步（补充决策 4）──
  // prop 引用变化 → 非受控模式整体替换内部 chats。仅当「流式已停」（!generating）时才替换：
  // - 终态（success/error/cancelled）后 pages 拉历史 → generating=false → 允许替换；
  // - 流式过程中（generating=true）即使 syncedMessages 引用变化（如草稿惰性建会话时
  //   registerConversation 重置 store.messages 引发的新引用）也跳过，保住正在流式的展示（ADR-006 不变量）。
  // 采用 React「prop 变化时调整 state」渲染期模式：渲染期间 setState，React 立即丢弃本次输出并重渲染，
  // 规避 effect 内 setState 引发的级联渲染（react-hooks/set-state-in-effect）。
  // 不能在此写 chatRef/其它 ref（lint 禁止渲染期访问 ref）——chatsRef 由下方「每次渲染同步」effect 兜底。
  const [prevSyncedMessages, setPrevSyncedMessages] = useState<SemiChats | undefined>(syncedMessages);
  // 防空覆盖守卫：仅当 syncedMessages 非空才整体替换内部 chats（根治 bug1/2 闪空态/卡草稿）。
  // run 终态后 pages 拉历史若暂时为空（后端尚未收口），空数组不得把已流式的 internalChats 覆盖成空；
  // 真实切换会话靠上方 conversationId 生命周期 effect 重置画布，不依赖本处清空。
  const syncedJustChanged =
    syncedMessages &&
    Array.isArray(syncedMessages) &&
    syncedMessages.length > 0 &&
    !isControlled &&
    !generating &&
    syncedMessages !== prevSyncedMessages;
  if (syncedJustChanged) {
    setPrevSyncedMessages(syncedMessages);
    // 增量合并，保留既有消息 id：按语义（role+文本签名）对齐，复用 prev 中对应消息的 id，
    // 使 AIChatDialogue 列表 key 稳定、只做增量更新，避免整棵列表重建 + 滚动重置造成的「全页面刷新」闪烁。
    setInternalChats(mergeSyncedChats(internalChats, syncedMessages));
  }

  // 同步替换的观测回调（外部副作用 → 放 effect，不在渲染期调用父组件回调；由 syncedJustChanged 一次性触发）
  useEffect(() => {
    if (syncedJustChanged) {
      onMessagesChange?.(syncedMessages);
    }
  }, [syncedJustChanged, syncedMessages, onMessagesChange]);

  // ── 动作 ──

  /**
   * 发送消息：追加用户消息 → runAgent（POST 仅「受理/失败」信号，主动 prompt 后走事件驱动终态）。
   *
   * 用户输入先 push 到 agent.messages；ChatAgent 组装 RunAgentInput 时自动带上 threadId + messages。
   * runParameters 只承载 tools/context/forwardedProps/resume 等运行参数。
   * POST 受理失败（422 running/waiting 等非法请求，无事件回补）→ catch 中手动把占位消息置 failed。
   */
  const sendMessage = useCallback(
    async (text: string, attachments?: ChatAttachmentInput[]) => {
      if (generating || runState === 'waiting') return; // 防重入（waiting 态需先 resume）

      // 0. 文件上传编排（挂起附件 / 续聊引入的附件）：
      //    - 首聊草稿（threadId 为空）：先 ensureThreadId 惰性建会话，再逐个上传挂起文件拿 path；
      //    - 续聊（threadId 已有）：attach 即已上传（attachment 带 path）；对仍挂起的兜底上传。
      //    上传完成回填 a.path，供下方组装 file 块。
      const pending = (attachments ?? []).filter((a) => !a.path);
      // ⚠️ 临时联调埋点：观察发送时附件编排状态
      console.info('[facai-debug] sendMessage 附件编排', JSON.stringify({
        attachments: (attachments ?? []).map((a) => ({ name: a.name, hasPath: !!a.path, path: a.path ?? null })),
        pendingCount: pending.length,
        hasUploadFile: !!uploadFile,
        threadId: agent.threadId ?? null,
      }));
      if (pending.length > 0) {
        if (!uploadFile) {
          onError?.(new Error('缺少文件上传能力'));
          return;
        }
        await agent.ensureThreadId(); // 幂等：草稿建会话回填，续聊立即通过
        const cid = agent.threadId!; // override：ensureThreadId 后必非空（建会话失败已 throw）
        const resps = await Promise.all(pending.map((a) => uploadFile(cid, a.file)));
        for (let i = 0; i < pending.length; i += 1) pending[i].path = resps[i].path;
      }
      const uploadedPaths = (attachments ?? [])
        .filter((a) => !!a.path)
        .map((a) => a.path!); // override：filter 已收窄非空
      const hasFiles = uploadedPaths.length > 0;

      // 1. 追加用户消息到 Semi chats（用于显示）
      const userMsg = hasFiles ? createUserMessageWithFiles(text, uploadedPaths) : createUserMessage(text);
      updateChats((prev) => [...prev, userMsg]);

      // 2. 构造 user AgentMessage 并加入 agent（供 ChatAgent 组装 RunAgentInput）
      const agentUserMessage: AgentMessage = {
        id: generateMessageId(),
        role: 'user',
        // 带文件 → 块数组（text 块 + 各 file 块）；无文件保持纯字符串（对齐后端 untagged，行为不回归）
        content: hasFiles
          ? [{ type: 'text', text }, ...uploadedPaths.map((path) => ({ type: 'file' as const, path }))]
          : text,
      };

      if (transformInput) {
        // transformInput 作用于 messages 数组：可追加 system prompt / 改写文本 / 附加上下文
        const transformedMessages = transformInput([...agent.messages, agentUserMessage]);
        agent.setMessages(transformedMessages);
      } else {
        agent.addMessage(agentUserMessage);
      }

      // ── 乐观更新：立即插入占位消息 + 进入 generating / running，不等后端 RUN_STARTED ──
      const placeholder = createAssistantPlaceholder();
      assistantMessageIdRef.current = placeholder.id;
      updateChats((prev) => [...prev, placeholder]);
      setGenerating(true);
      updateRunState('running');

      // 3. 构建 subscriber 并发起 run（解析于 POST 受理；终态由通道事件驱动）
      const subscriber = buildSubscriber();
      try {
        await agent.runAgent(runParameters ?? {}, subscriber);
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        onError?.(error);
        updateRunState('error');
        setGenerating(false);
        // POST 失败后无事件回补 → 手动把占位消息置 failed，避免残留 in_progress
        const msgId = assistantMessageIdRef.current;
        if (msgId) {
          updateChats((prev) => prev.map((m) => (m.id === msgId ? withStatus(m, 'failed') : m)));
        }
        resetRunContext();
      }
    },
    [
      generating,
      runState,
      agent,
      transformInput,
      runParameters,
      uploadFile,
      buildSubscriber,
      updateChats,
      onError,
      updateRunState,
      resetRunContext,
    ],
  );

  /**
   * resume 恢复 run：构造 ResumeEntry[] 合并进 runParameters 经 agent.runAgent 发送。
   * 由 AskUserCard 提交触发。内部 runState='waiting' 或后端原始 conversationStatus='waiting' 时有效。
   * resume 由组件内部状态机注入，叠加在 pages 提供的 runParameters（tools/context/forwardedProps）之上（ADR-005 §2）。
   */
  const resumeRun = useCallback(
    async (entries: ResumeEntry[]) => {
      // 可 resume：内部 waiting（活体中断事件已到位）或后端原始 status 已置 waiting（权威暂停态，
      // 兜底中断事件未处理/漏收的情况）。两者皆满足时前端才能解锁卡片并允许提交。
      if (runState !== 'waiting' && conversationStatus !== 'waiting') {
        return;
      }

      // ── 乐观回填：将 entries 答案写入 chats 中对应的 AskUserMessage.result ──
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
      const placeholder = createAssistantPlaceholder();
      assistantMessageIdRef.current = placeholder.id;
      updateChats((prev) => [...prev, placeholder]);
      setGenerating(true);
      updateRunState('running');

      const subscriber = buildSubscriber();
      // resume 模式 messages 可为空（spec/chat.md）；后端经 threadId 重建上下文。
      // 清空 agent.messages 避免 MESSAGES_SNAPSHOT 残留的脏消息触发校验失败。
      agent.setMessages([]);
      const params = { ...runParameters, resume: entries };
      try {
        await agent.runAgent(params, subscriber);
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        onError?.(error);
        updateRunState('error');
        setGenerating(false);
        const msgId = assistantMessageIdRef.current;
        if (msgId) {
          updateChats((prev) => prev.map((m) => (m.id === msgId ? withStatus(m, 'failed') : m)));
        }
        resetRunContext();
      }
    },
    [runState, conversationStatus, agent, runParameters, buildSubscriber, onError, updateRunState, updateChats, resetRunContext],
  );

  /**
   * 停止生成：abortRun（POST /chat/stop，协作式）+ 占位消息置 cancelled。
   * 触发 onRunFinished（终态 cancelled → pages 拉历史刷新）前已清空 assistantMessageIdRef，
   * 让整体替换以后端为准，避免与本地 cancelled 态竞争。
   */
  const stopGenerate = useCallback(async () => {
    const msgId = assistantMessageIdRef.current;
    if (msgId) {
      updateChats((prev) => prev.map((m) => (m.id === msgId ? withStatus(m, 'cancelled') : m)));
    }
    setGenerating(false);
    updateRunState('cancelled');
    resetRunContext();
    // 等待 /chat/stop 真正收口（后端置 stopped 终态）后再触发刷新，确保会话列表 status 同步，
    // 避免在收口前立即拉取读到旧值 running 后不再更新。
    await agent.abortRun();
    onRunFinished?.();
  }, [agent, updateChats, updateRunState, resetRunContext, onRunFinished]);

  return { chats, steps, generating, runState, sendMessage, stopGenerate, resumeRun };
}

export type { UseAgUiChatParams, UseAgUiChatReturn };
export { useAgUiChat };