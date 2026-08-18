# 步骤 08：pages + store 草稿会话流程

> 文件：`src/stores/chat.ts`（改造）、`src/pages/chat/index.tsx`（改造）、`src/test/unit/chat-store.test.ts`（改造）
> 依赖：[步骤 04](./04-chat-agent-service.md)（createAgent 可空 threadId + onConversationCreated）、[步骤 07](./07-component-types.md)（组件表面）

---

## 目标

落地「新建会话草稿态」（ADR-006 决策 1）：点「新建会话」零后端调用；首条消息发送时经 agent 惰性建会话（create → 开通道 → 发送三步串联）；新建成功后列表前置 + 高亮，但**对话区不重挂载**（保住正在进行的首轮流式展示）。

---

## 模块结构

```
src/stores/chat.ts        [改造] createConversation 改草稿态；新增 chatKey / registerConversation
src/pages/chat/index.tsx  [改造] chatKey 驱动 agent 构造；onConversationCreated 回调；渲染条件放宽
src/pages/chat/adapt-messages.ts  [改造] ContentBlock 映射补 reasoning → type:'reasoning' ContentItem（用户决策 2026-08-18）
src/test/unit/chat-store.test.ts  [改造] 草稿 createConversation + registerConversation 用例
src/test/unit/adapt-messages.test.ts  [改造] reasoning 块映射用例（含 artifact 未知块忽略）
```

---

## 核心定义

### 1. `src/stores/chat.ts`

```typescript
interface ChatState {
  conversations: Conversation[];
  /** 会话列表高亮（registerConversation 后指向新建会话） */
  activeConversationId: string | null;
  /** 对话区当前挂载的会话 key（null = 草稿态）；registerConversation 不更新它（避免重挂载丢流） */
  chatKey: string | null;
  loadingConversations: boolean;
  messages: MessageRecord[];
  loadingMessages: boolean;

  loadConversations: () => Promise<void>;
  selectConversation: (id: string) => Promise<void>;
  /** 草稿态：本地置 chatKey=null，零后端调用；真实创建推迟到首条消息（agent 惰性建会话） */
  createConversation: () => void;
  /** 草稿惰性创建成功回调（由 pages 经 createAgent 的 onConversationCreated 注入） */
  registerConversation: (conv: Conversation) => void;
  /** run 终态后拉取该会话历史（补充决策 4）；防竞态守卫同 selectConversation */
  refreshMessages: (conversationId: string) => Promise<void>;
}
```

动作改造：

```typescript
async loadConversations() {
  // 现有逻辑 + set 中补 chatKey: firstId（默认选中首个会话，联动拉历史）
}

async selectConversation(id) {
  // 现有逻辑 + set 中补 chatKey: id
}

createConversation() {
  // 不再调 chatService.createConversation()（ADR-006：点新建不打后端，避免空会话）
  set({ activeConversationId: null, chatKey: null, messages: [], loadingMessages: false });
}

registerConversation(conv) {
  set((s) => ({
    conversations: [conv, ...s.conversations],
    activeConversationId: conv.id, // 列表高亮新会话
    chatKey: s.chatKey,            // 对话区保持草稿会话，不重挂载（首轮流式不丢）
    // ⚠️ 不重置 messages / 不重建引用：草稿态 messages 本就为 []，且 pages 的
    //    syncedMessages={adaptMessages(messages)}（memo 依赖 [messages]）会随引用变化
    //    触发 hook「整体替换内部 chats」——若在此重置为新 []，首轮流式展示会被清空。
    //    （终态刷新路径由 refreshMessages 写入新引用，届时替换是预期的收敛动作。）
    loadingMessages: false,
  }));
}

async refreshMessages(conversationId) {
  try {
    const result = await chatService.listMessages(conversationId);
    // 防竞态：仅当仍是该会话（activeConversationId 未变）时写入；终态刷新不置 loadingMessages（避免闪烁）
    if (get().activeConversationId === conversationId) {
      set({ messages: result.items });
    }
  } catch {
    // 刷新失败保持现状（流式展示仍在），不阻塞；错误可经 onError 上抛（可选）
  }
}
```

### 2. `src/pages/chat/index.tsx`

```typescript
const {
  conversations, activeConversationId, chatKey, loadingConversations,
  messages, loadingMessages, loadConversations, selectConversation, createConversation, registerConversation, refreshMessages,
} = useChatStore();
const token = useAuthStore((s) => s.token);

useEffect(() => { void loadConversations(); }, [loadConversations]);

// 草稿惰性创建成功 → 挂进列表 + 高亮（chatKey 不变 → 对话区不重挂载）
const handleConversationCreated = useCallback(
  (conv: Conversation) => registerConversation(conv),
  [registerConversation],
);

// run 终态 → 拉该会话历史做权威刷新（补充决策 4）。
// 目标会话取 store 实时值（getState 防闭包过期）：草稿首条消息创建会话后 activeConversationId 已指向新会话。
const handleRunFinished = useCallback(() => {
  const id = useChatStore.getState().activeConversationId;
  if (id) void refreshMessages(id);
}, [refreshMessages]);

// agent 由 chatKey 驱动（可空 = 草稿）；token 存在即构造（草稿态也能直接输入发首条消息）
const agent = useMemo(
  () => (token ? chatService.createAgent(chatKey, token, { onConversationCreated: handleConversationCreated }) : null),
  [token, chatKey, handleConversationCreated],
);

const initialMessages = useMemo(() => adaptMessages(messages), [messages]);

const activeConversation = useMemo(
  () => (chatKey ? conversations.find((c) => c.id === chatKey) : undefined),
  [conversations, chatKey],
);
const conversationStatus: ConversationStatus = activeConversation?.status ?? 'active';

// 渲染：
// - 对话区：agent && !loadingMessages → FAiChat key={chatKey ?? 'draft'}
//     onRunFinished={handleRunFinished}  syncedMessages={initialMessages}
//   （syncedMessages = adaptMessages(store.messages)：终态刷新后引用变化 → hook 整体替换展示）
// - 空态文案改「开始对话」（草稿态即可直接输入，无需先点新建）
// - 历史区 header「+ 新建会话」→ createConversation()（草稿）
// - 列表项点击 → selectConversation(id)
```

> 移除页面原「activeConversationId && token 才构造 agent」的条件——草稿态（chatKey=null）也构造 agent（threadId 可空），使「无会话也能直接输入」成立。

### 3. `src/pages/chat/adapt-messages.ts`（reasoning 映射，用户决策 2026-08-18）

openapi `ContentBlock` 新增 `reasoning` 变体（DeepSeek 思考，仅 Assistant 携带，JSONB tag=reasoning）。若不映射，每次 run 终态拉历史整体替换展示后，流式阶段展示过的思考内容会消失。在 `adaptMessages` 的 ContentBlock 循环中追加分支：

```typescript
// 与运行时通道 buildReasoningContentItem 形状完全一致（type:'reasoning' + content:[{type:'output_text', text}]），
// 由 FAiChat 的 reasoning renderer 渲染折叠面板；展示顺序由 sortContentItems 置顶（reasoning 权重 0）
} else if (block.type === 'reasoning') {
  currentBatch.items.push({
    type: 'reasoning',
    content: [{ type: 'output_text', text: block.reasoning }],
  });
}
```

> 其余变体行为不变：`artifact`（openapi 产物块，有 /media 下载接口）**本期不映射不渲染**（用户决策：前端暂无产物渲染 UI，声明为已知边界）——现状 for 循环只匹配 text/tool_use/tool_result/reasoning，未知 type 天然跳过不崩。`TextBlock` 类型层面由步骤 01 的 `ReasoningBlock` 并入 `ContentBlock` 判别联合，`adaptMessages` 内用 `block.type === 'reasoning'` 收窄即可（无 `as` 断言）。

---

## 调用关系

```
stores/chat.ts
  ├──► services/chat（listConversations / listMessages）   ← createConversation 不再调用 service
  └──► pages/chat/index.tsx（chatKey / registerConversation / refreshMessages / activeConversationId）

pages/chat/index.tsx
  ├──► services/chat.createAgent(chatKey, token, { onConversationCreated: registerConversation })
  └──► components/f-ai-chat（key={chatKey ?? 'draft'}，agent 注入，onRunFinished / syncedMessages）

时序（新建会话 → 首条消息）：
  点「新建会话」→ createConversation()（chatKey=null，零后端调用）
  输入首条消息 → FAiChat.sendMessage → agent.runAgent
    ├─ ensureThreadId（null → chatService.createConversation() → onConversationCreated(conv)
    │      → store.registerConversation：列表前置 + 高亮，chatKey 仍 null 不重挂载）
    ├─ ensureChannel（开 GET /chat/stream?conversation_id=新id，await 订阅就绪 RAW 事件）
    └─ POST /chat … → 受理 → 事件流驱动首轮展示
  RUN_FINISHED(success) → hook 触发 onRunFinished → handleRunFinished → refreshMessages(conv.id)
    → store.messages 更新 → adaptMessages 新引用 → syncedMessages 生效 → 对话区整体替换为后端权威历史
  后续用户点列表中该会话 → selectConversation(conv.id) → chatKey=conv.id → 重挂载 + 拉历史
```

---

## 设计要点

1. **`chatKey` 与 `activeConversationId` 分离**：前者是「对话区挂载会话」（null = 草稿），后者是「列表高亮」。`registerConversation` 只动高亮、不动 chatKey——这是避免「首条消息发出后 key 变化导致重挂载丢流」的关键（key={chatKey ?? 'draft'} 全程稳定）。
2. **`createConversation` 降为同步草稿动作**：不再 await 后端；`loadingMessages` 语义不受影响（草稿无历史）。契约从「创建后选中新会话」变为「进入草稿态」。
3. **agent 构造条件放宽为 token 存在**：草稿态（chatKey=null）也能构造 agent（threadId 可空），「无任何会话时直接输入」成为一等路径，空态文案相应收敛。
4. **首轮流式不丢**：草稿会话的首条消息在对话区全程连续（agent 实例不变、key 不变）；切走再切回才重挂载并展示后端落库历史。
5. **终态刷新（补充决策 4）**：`handleRunFinished` 经 `getState()` 取实时 `activeConversationId`——草稿首条消息创建会话后该值已指向新会话，避免闭包过期；`refreshMessages` 复用 `listMessages`（page=1/per_page=100），防竞态守卫与 `selectConversation` 同源，且不置 `loadingMessages`（避免终态闪烁）。`syncedMessages={initialMessages}` 引用稳定（memo），仅刷新后变化才触发 hook 替换。
6. **syncedMessages 引用替换是「双刃剑」**：hook 的替换逻辑「引用变化即整体替换」保证终态收敛，但也意味着**任何**导致 `messages` 引用变化的动作都会清空当前流式展示。因此除 `refreshMessages` 外，其余动作（尤其 `registerConversation`）**不得**重置 `messages` 引用（草稿态本就为空，重置无意义且有害）；`createConversation`（进入草稿）重置是安全的——此时对话区 key 已切到 'draft' 重挂载，本地 chats 本就重建。
