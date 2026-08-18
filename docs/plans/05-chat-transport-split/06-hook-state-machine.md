# 步骤 06：hook 状态机改造（防御机制核心）

> 文件：`src/components/f-ai-chat/use-ag-ui-chat.ts`、`src/test/component/f-ai-chat/use-ag-ui-chat.test.ts`
> 依赖：[步骤 01](./01-schemas-and-deps.md)（AgentSubscriber/payload）、[步骤 03](./03-chat-agent-transport.md)（agent 表面 connect/dispose/受理语义）、[步骤 05](./05-adapter-message-id.md)（messageId 内容项 + 查找/替换原语）

---

## 目标

把事件状态机改为**防御式增量模型**：

```
收到 STARTED  → 建立对应内容项（文本/思考项携带 messageId；RUN_STARTED 建立助手消息）
收到 delta    → 去 messages 找含该 messageId 内容项的消息 → 有则更新，没有 → 静默丢弃
收到 END      → 同上（收尾：buffer 兜底替换 / 清累积）
```

同时落地：runId 守卫、buffer 累计（CONTENT 给原始 delta）、`connect/dispose` 生命周期、POST 受理失败置 failed、**run 终态触发 `onRunFinished` + `syncedMessages` 历史整体替换**（补充决策 4）。

---

## 模块结构

```
src/components/f-ai-chat/use-ag-ui-chat.ts   [改造]
src/test/component/f-ai-chat/use-ag-ui-chat.test.ts  [改造]
```

---

## 核心定义

```typescript
// 类型来源切换：不再 import '@ag-ui/client'
import type { AgentSubscriber, AgentMessage, RunAgentParameters } from '@/schemas/agent';
import type { ChatAgentSurface } from '@/schemas/agent';

interface UseAgUiChatParams {
  agent: ChatAgentSurface;   // 原 AbstractAgent
  /** 终态（success / error / cancelled）回调：pages 据此拉取该会话历史做权威刷新（补充决策 4）；waiting 不触发 */
  onRunFinished?: () => void;
  /** 外部历史同步：run 终态后 pages 适配的后端消息；引用变化时非受控模式整体替换内部 chats */
  syncedMessages?: SemiChats;
  // …其余 props 不变（controlledChats / transformInput / runParameters / conversationStatus / 钩子）…
}

// ── 新增内部状态 refs ──
const activeRunIdRef = useRef<string | null>(null);              // 当前活跃 run（runId 守卫）
const assistantMessageIdRef = useRef<string | null>(null);       // 当前回合助手消息（保留）
const textBuffersRef = useRef<Map<string, string>>(new Map());   // messageId → 累计文本
const reasoningBuffersRef = useRef<Map<string, string>>(new Map()); // messageId → 累计思考
```

### subscriber（防御机制核心）

```typescript
const buildSubscriber = useCallback((): AgentSubscriber => ({
  // ── 生命周期 ──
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

  onRunFinishedEvent({ runId, outcome }) {
    if (runId && activeRunIdRef.current && runId !== activeRunIdRef.current) return; // runId 守卫：过期 run 的收尾忽略
    const msgId = assistantMessageIdRef.current;
    if (msgId) updateChats((prev) => prev.map((m) => (m.id === msgId ? withStatus(m, 'completed') : m)));
    setGenerating(false);
    if (outcome.type === 'interrupt') {
      updateRunState('waiting');
      const askUserMsgs = (outcome.interrupts ?? []).filter(isAskUserInterrupt).map(interruptToAskUserMessage);
      if (askUserMsgs.length > 0 && msgId) {
        updateChats((prev) => prev.map((m) => {
          if (m.id !== msgId) return m;
          const content = Array.isArray(m.content) ? m.content : [];
          return withSortedContent({ ...m, content: [...content, ...askUserMsgs] });
        }));
      }
    } else {
      updateRunState('idle');
      onRunFinished?.();             // 终态 success → 通知 pages 拉历史刷新（waiting 不触发）
    }
    activeRunIdRef.current = null;
    assistantMessageIdRef.current = null;
    textBuffersRef.current.clear();
    reasoningBuffersRef.current.clear();
  },

  onRunErrorEvent({ runId, message }) {
    if (runId && activeRunIdRef.current && runId !== activeRunIdRef.current) return;
    const msgId = assistantMessageIdRef.current;
    if (msgId) updateChats((prev) => prev.map((m) => (m.id === msgId ? withStatus(m, 'failed') : m)));
    setGenerating(false);
    onError?.(new Error(message ?? 'Run failed'));
    updateRunState('error');
    onRunFinished?.();               // 终态 error → 通知 pages 拉历史刷新（后端可能已落库部分内容）
    activeRunIdRef.current = null;
    assistantMessageIdRef.current = null;
    textBuffersRef.current.clear();
    reasoningBuffersRef.current.clear();
  },

  // ── 文本：STARTED 建立内容项 ──
  onTextMessageStartedEvent({ messageId }) {
    ensureAssistantMessage();                 // RUN_STARTED 可能已丢（重连）→ 兜底建助手消息
    const msgId = assistantMessageIdRef.current;
    if (!msgId) return;
    if (!textBuffersRef.current.has(messageId)) textBuffersRef.current.set(messageId, '');
    updateChats((prev) => prev.map((m) =>
      m.id === msgId
        ? withSortedContent(replaceContentItemById(m, messageId, buildTextContentItem('', messageId)))
        : m,
    ));
  },

  // ── 文本：delta 按 messageId 查找，找不到静默丢弃（补充决策核心）──
  onTextMessageContentEvent({ messageId, delta }) {
    const holder = findMessageWithContentItem(chatsRef.current ?? [], messageId);
    if (!holder) return;                       // 未收到过对应 START → 静默丢弃
    const next = (textBuffersRef.current.get(messageId) ?? '') + delta;
    textBuffersRef.current.set(messageId, next);
    updateChats((prev) => prev.map((m) =>
      m.id === holder.id
        ? withSortedContent(replaceContentItemById(m, messageId, buildTextContentItem(next, messageId)))
        : m,
    ));
  },

  // ── 文本：END 收尾（同上查找；若后端携带完整 buffer 则兜底替换补齐断线丢失）──
  onTextMessageEndEvent({ messageId, textMessageBuffer }) {
    const holder = findMessageWithContentItem(chatsRef.current ?? [], messageId);
    if (!holder) return;                       // 静默丢弃
    const final = textMessageBuffer ?? textBuffersRef.current.get(messageId) ?? '';
    textBuffersRef.current.delete(messageId);
    updateChats((prev) => prev.map((m) =>
      m.id === holder.id
        ? withSortedContent(replaceContentItemById(m, messageId, buildTextContentItem(final, messageId)))
        : m,
    ));
  },

  // ── 思考：与文本同构（reasoningBuffersRef + buildReasoningContentItem）──
  onReasoningMessageStartedEvent({ messageId }) { /* 同文本 STARTED */ },
  onReasoningMessageContentEvent({ messageId, delta }) { /* 同文本 delta */ },
  onReasoningMessageEndEvent({ messageId, reasoningMessageBuffer }) { /* 同文本 END */ },

  // ── 工具调用：按 toolCallId 查找去重（appendToolCallToGroup 已幂等），找不到丢弃 ──
  // 注意：toolCallName / toolCallArgs 由 agent 层累积补全后随 payload 送达（步骤 03 的 TOOL_CALL_ARGS 累积），
  //       hook 不拼接参数片段，直接消费完整对象（现状代码的完整 args 来自 @ag-ui/client 内部累积，职责随 client 移除迁移到 agent）。
  onToolCallEndEvent({ toolCallId, toolCallName, toolCallArgs }) {
    const msgId = assistantMessageIdRef.current;
    if (!msgId) return;                        // 无活跃回合 → 丢弃（含孤儿 TOOL_CALL_END）
    updateChats((prev) => prev.map((m) =>
      m.id === msgId ? withSortedContent(appendToolCallToGroup(m, toolCallId, toolCallName, toolCallArgs)) : m,
    ));
  },

  onToolCallResultEvent({ toolCallId, content, isError }) {
    // 在 chats 里找含 tool_call/ask_user id===toolCallId 的消息 → 无则静默丢弃
    // 有则回填 result（现状 withToolCallResultInGroup + ask_user 分支）
  },

  onStepStartedEvent({ stepName }) { /* 现状逻辑 */ },
  onStepFinishedEvent({ stepName }) { /* 现状逻辑 */ },
}), [updateChats, updateRunState, onError, onRunFinished]);
```

### 生命周期与动作调整

```typescript
// 挂载：attach 通道 + 注册被动 subscriber（attach 阶段实时回显，用户决策 2026-08-18）
// 进行中 run 的后续事件经防御式增量模型实时回显（START 建项 / 孤儿 delta 丢弃 / 终态 onRunFinished 拉历史收敛）；
// 切会话经 key 重挂载 = 新 agent = 新通道
useEffect(() => {
  agent.connect();
  agent.setSubscriber(buildSubscriber());
  return () => {
    agent.dispose();           // 卸载：关通道 + 清 subscriber（不 POST stop，run 继续后端执行）
  };
}, [agent, buildSubscriber]);

// 外部历史同步（补充决策 4）：引用变化 → 非受控模式整体替换内部 chats（终态已停流，无增量冲突）
useEffect(() => {
  if (syncedMessages && !isControlled) {
    setInternalChats(syncedMessages);
  }
}, [syncedMessages, isControlled]);

// sendMessage：基本不变，仅 await 语义变为「POST 受理」；受理失败（如 422 running）把占位消息置 failed
try {
  await agent.runAgent(runParameters ?? {}, subscriber);
} catch (err) {
  const error = err instanceof Error ? err : new Error(String(err));
  onError?.(error);
  updateRunState('error');
  setGenerating(false);
  if (assistantMessageIdRef.current) {
    // 新增：POST 失败后无事件回补，手动把占位消息置 failed，避免残留 in_progress
    const msgId = assistantMessageIdRef.current;
    updateChats((prev) => prev.map((m) => (m.id === msgId ? withStatus(m, 'failed') : m)));
    assistantMessageIdRef.current = null;
  }
}

// stopGenerate：agent.abortRun()（POST /chat/stop，幂等，返回 ChatStopResponse）+ 按受理语义分支：
//   - status === 'accepted' | 'noop'：置 cancelled + onRunFinished?.()（终态 cancelled → 拉历史刷新）
//   - status === 'waiting_hint'：ask_user 挂起中，停止被后端拒绝——**保持 waiting 态**（不置 cancelled、不触发
//     onRunFinished），提示走 resume（ADR-025「挂起提示走 resume」与 ADR-005 衔接）
//   - 请求失败（abortRun 内部已静默归一为 { status: 'noop', message }，不 reject）：按 noop 处理（置 cancelled +
//     onRunFinished）——停止是 best-effort，本地先收口
// resumeRun：agent.setMessages([]) + runAgent({ ...runParameters, resume })（现状逻辑，payload 类型换 RunAgentParameters）
// 注意：stopGenerate 触发 onRunFinished 前须先清 assistantMessageIdRef（置 cancelled 后），避免 pages 拉回历史时
//       与本地 cancelled 态竞争——历史整体替换在后，以后端为准。
// runId 守卫说明：runId 以**事件内 runId** 为准（RUN_STARTED 记录、RUN_FINISHED/RUN_ERROR 对比）。
//       前端传入的 runParameters.runId 仅是 openapi 定案的 hint（实际 runId 由后端 sink 分配），
//       不得用它初始化 activeRunIdRef——否则守卫会误杀本 run 的收尾事件。
```

---

## 调用关系

```
use-ag-ui-chat.ts
  ├──► schemas/agent（AgentSubscriber / AgentMessage / RunAgentParameters / ChatAgentSurface）
  ├──► ag-ui-adapter（buildTextContentItem(id) / findMessageWithContentItem / replaceContentItemById / 状态辅助）
  └──► agent（ChatAgentSurface：connect / runAgent / abortRun / dispose / addMessage / setMessages）
```

```
防御机制数据流（孤儿 delta）：
  断线 → 重连（agent 层）→ TEXT_MESSAGE_CONTENT { messageId: X } 到达
  → findMessageWithContentItem(chats, X) → 无（START 在断线窗口内丢失）
  → return（静默丢弃，不更新任何状态、不报错）

正常流：
  TEXT_MESSAGE_STARTED {X} → 内容项 {id:X, text:''} 建立
  CONTENT {X, '你'}       → 找到 X → buffer='你' → 内容项 text='你'
  CONTENT {X, '好'}       → 找到 X → buffer='你好' → 内容项 text='你好'
  END {X}                 → 找到 X → 保持'你好'，清 buffer 条目
```

---

## 设计要点

1. **「去 messages 找」= `findMessageWithContentItem`**：delta/end 一律先查 chats（经 `chatsRef` 拿最新值），命中才更新；未命中即「未收到过 start」→ **静默丢弃**（用户补充决策，不报错不建脏数据）。这一条同时天然解决「重连后孤儿增量」与「重复事件幂等」。**attach 阶段实时回显（用户决策 2026-08-18）也走同一模型**：挂载时 hook 经 `agent.setSubscriber()` 注册被动 subscriber（见「生命周期与动作调整」挂载 effect），attach 期间到达的进行中 run 事件同样「STARTED 建项 / delta 按 messageId 查找 / 孤儿丢弃 / 终态触发 onRunFinished」——本 run 的 START 若在 attach 窗口前已发出（后端不补发），其后续 delta 为孤儿被丢弃，展示以终态拉历史收敛为准。
2. **runId 守卫以事件 runId 为准**：`RUN_FINISHED/RUN_ERROR` 只认当前活跃 run（`activeRunIdRef` 由 `RUN_STARTED` 事件写入），防止重连后**上一个 run 的迟到收尾**错误复位本轮状态；内容事件不依赖 runId（messageId 查找已足够精确）。**禁止**用 `runParameters.runId` 初始化守卫——openapi 定案前端 runId 仅 hint（实际 runId 由后端 sink 分配），两者不等。**RUN_ERROR 的 runId 可选**（协议 `RunErrorEventSchema` 仅保证 message/code，runId 属 passthrough，见步骤 01/03）：守卫用 `runId && …` 短路，缺失时直接放行（终态收敛仍由 `onRunFinished` 保证）。
3. **累积职责上移 hook**：CONTENT 给原始 delta（步骤 03 分发），hook 按 messageId 累积；`END` 若后端携带完整 buffer 则兜底替换——断线丢失的 delta 由此部分补救（用户已接受残缺文本的取舍，见 README 已知边界）。
4. **POST 受理失败置 failed**：两段式下 POST 可能被 422 拒绝（running/waiting 非法请求），此时无事件回补；catch 分支手动置 failed，修复现状「422 后占位消息残留 in_progress」的隐患。
5. **connect/dispose + 被动 subscriber 由 hook 生命周期持有**：挂载时 `connect()`（attach，含进行中 run 的事件流）+ `setSubscriber(buildSubscriber())`（实时回显，用户决策 2026-08-18——修复旧设计「attach 期间 run 终态不上抛 hook、界面冻结到用户手动操作」的缺陷）；卸载时 `dispose()` 关闭通道 + 清订阅者；组件重挂载（key 变化）即重建 agent + 通道（ADR-006 决策 3「通道生命周期归组件内 agent 层」）；草稿态（agent.threadId=null）下 connect 在 agent 层跳过，不产生请求，被动 subscriber 注册无副作用（无通道即无事件）。
6. **终态刷新（补充决策 4）**：`onRunFinished` 只在 success / error / cancelled 三个终态触发（waiting 是暂停不触发），pages 收到后拉取该会话历史；`syncedMessages` 是「整体替换」通道，引用变化才生效（页面 memo 稳定防误触发）。组件不直连 service——拉取编排在 pages/store，组件只发信号 + 收替换数据。
7. **停止语义区分（ADR-025 定案）**：`stopGenerate` 消费 `abortRun()` 返回的 `ChatStopResponse.status`——`accepted/noop` 置 cancelled + 触发刷新；`waiting_hint` 保持 waiting 并提示走 resume（不置 cancelled、不触发刷新）；`abortRun` 内部将请求失败静默归一为 `noop`（不 reject），hook 无需 catch。`waiting` 态停止按钮在 UI 上本就不展示（inputLocked），该分支主要防御后端拒绝/幂等场景。
