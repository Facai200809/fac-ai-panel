# 步骤 06：FAiChat 装配 + pages 装配

> 文件：`src/components/f-ai-chat/index.tsx`、`src/pages/chat/index.tsx`
> 依赖：[步骤 02](./02-adapter.md)（FAiChatProps.conversationStatus / AgUiChatRunState）、[步骤 03](./03-hook.md)（resumeRun 动作）、[步骤 04](./04-ask-user-card.md)（AskUserCard 组件）、[步骤 05](./05-adapt-messages.md)（adapt-messages ask_user 映射）

---

## 目标

**index.tsx**：透传 `conversationStatus`；`buildContentItemRenderer` 注册 `'ask_user'` 类型 → AskUserCard；hook 解构新增 `resumeRun`；构造 `handleAskUserSubmit` 闭包（ResumeEntry 构造 + resumeRun 调用）。

**pages/chat/index.tsx**：注入 `onError` → `Toast.error`；读 `Conversation.status` 传 `conversationStatus`；清理调试 console.log。

---

## 模块结构

```
src/
├── components/f-ai-chat/
│   └── index.tsx                    [改造] buildContentItemRenderer 扩 ask_user；resumeRun 装配
└── pages/chat/
    └── index.tsx                    [改造] onError Toast + conversationStatus + 清理 log
```

---

## 核心定义

### index.tsx 改造

#### 1. buildContentItemRenderer 扩展

```typescript
import AskUserCard from './renderers/ask-user-card';
import type { ConversationStatus, ResumeEntry } from '@/schemas/chat';

/**
 * 构建 Semi ContentItem 渲染器 map。
 * 新增 ask_user 注册项——渲染 AskUserCard 并闭包注入 conversationStatus / onAskUserSubmit。
 */
function buildContentItemRenderer(
  renderers: AgUiRendererOverrides,
  conversationStatus: ConversationStatus,
  onAskUserSubmit: (interruptId: string, payload: string | string[]) => void,
): DialogueContentItemRendererMap {
  const map: DialogueContentItemRendererMap = {};
  // 现有：custom_tool_call / reasoning（不变）
  // ...

  // ── 新增：ask_user → AskUserCard ──
  map['ask_user'] = (item) => {
    const askItem = item as {
      id?: string; call_id?: string; args?: AskUserArgs; result?: string;
    };
    const itemId = askItem.id ?? askItem.call_id ?? '';
    return (
      <AskUserCard
        id={itemId}
        args={askItem.args ?? { question: '' }}
        result={askItem.result}
        conversationStatus={conversationStatus}
        onSubmit={(payload) => onAskUserSubmit(itemId, payload)}
      />
    );
  };
  return map;
}
```

#### 2. FAiChat 主组件改造

```typescript
const FAiChat: React.FC<FAiChatProps> = (props) => {
  const {
    // ... 现有解构 ...
    conversationStatus = 'active',  // 新增（缺省 active，不影响非中断场景）
  } = props;

  // hook 新增 resumeRun 解构
  const { chats, steps, generating, runState, sendMessage, stopGenerate, resumeRun } = useAgUiChat({
    // ... 现有参数不变 ...
  });

  // ── ask_user 提交 → 构造 ResumeEntry → resumeRun ──
  const handleAskUserSubmit = useCallback(
    (interruptId: string, payload: string | string[]) => {
      const entry: ResumeEntry = {
        interruptId,
        status: 'resolved',
        payload,
      };
      void resumeRun([entry]);
    },
    [resumeRun],
  );

  // buildContentItemRenderer 闭包注入 conversationStatus + handleAskUserSubmit
  const dialogueContentItemRenderer = useMemo(
    () => buildContentItemRenderer(mergedRenderers, conversationStatus, handleAskUserSubmit),
    [mergedRenderers, conversationStatus, handleAskUserSubmit],
  );

  // ── 输入框锁定：waiting 态也禁用（ADR-005 §3）──
  const inputLocked = generating || runState === 'waiting';

  // ... 其余组装（roleConfig / hasChats 等不变）...

  // ── 组装 JSX（仅 AIChatInput 的 generating prop 变更为 inputLocked）──
  // <AIChatInput generating={inputLocked} ... />  ← 原为 generating={generating}
};
```

### pages/chat/index.tsx 改造

```typescript
import { List, Empty, Spin, Typography, Toast } from '@douyinfe/semi-ui';
import type { ConversationStatus } from '@/schemas/chat';

const ChatPage: React.FC = () => {
    // ... 现有 store 解构 ...

    // ── 当前活跃会话的状态（驱动 AskUserCard disable + 输入框锁定）──
    const activeConversation = useMemo(
        () => conversations.find((c) => c.id === activeConversationId),
        [conversations, activeConversationId],
    );
    const conversationStatus: ConversationStatus =
        (activeConversation?.status as ConversationStatus) ?? 'active';

    // ... agent / initialMessages（不变）...

    return (
        <div className={styles.container}>
            <FCard className={styles.chatArea}>
                {agent && !loadingMessages ? (
                    <FAiChat
                        key={activeConversationId}
                        agent={agent}
                        initialMessages={initialMessages}
                        placeholder="输入消息，Enter 发送"
                        conversationStatus={conversationStatus}
                        onError={(error) => Toast.error(error.message)}
                    />
                ) : (
                    // ... loading / empty（不变）...
                )}
            </FCard>
            {/* ... 历史区（不变）... */}
        </div>
    );
};
```

---

## 调用关系

```
pages/chat/index.tsx
  ├── conversationStatus ◄── conversations.find(activeId).status
  ├── onError ──► Toast.error
  └── FAiChat (props: agent / initialMessages / conversationStatus / onError)
        │
        ├── useAgUiChat ──► resumeRun (步骤03)
        │
        ├── handleAskUserSubmit(interruptId, payload)
        │     └── ResumeEntry { interruptId, status:'resolved', payload }
        │           └── resumeRun([entry]) ──► agent.runAgent({ ...runParameters, resume })
        │
        └── buildContentItemRenderer(renderers, conversationStatus, handleAskUserSubmit)
              ├── map['custom_tool_call'] ──► ToolCallRenderer
              ├── map['reasoning']       ──► ReasoningRenderer
              └── map['ask_user']        ──► AskUserCard
                    ├── conversationStatus (闭包注入)
                    └── onSubmit → handleAskUserSubmit (闭包注入)
```

---

## 设计要点

1. **buildContentItemRenderer 用闭包注入 conversationStatus + handleAskUserSubmit**：Semi 的 `renderDialogueContentItem` 回调签名只有 `(item, message)`，无法直接传 props。利用 JS 闭包——在 `useMemo` 重建 map 时捕获最新 conversationStatus 和 handleAskUserSubmit，渲染时自然可访问。useMemo 依赖项含两者，保证状态切换时 map 重建。

2. **handleAskUserSubmit 构造 ResumeEntry**：收到 `(interruptId, payload)` 后组装 `{ interruptId, status: 'resolved', payload }`。resumeRun 内部检查 `runState === 'waiting'`，非 waiting 直接 return。payload 类型 `string | string[]` 由 AskUserCard 保证正确（按 type 分流）。

3. **conversationStatus 缺省 'active'**：pages 不传时默认 active（非中断态），AskUserCard 按纯 result 驱动，不影响非中断场景。pages 从 `conversations.find(id)` 读 status——如果会话列表已加载，status 直接可用，无需额外请求。

4. **onError → Toast.error（不再静默）**：ADR-005 §4 的核心——之前 pages 未传 onError，`AGUIError` 被静默吞掉（BUG 难以排查的直接原因）。现在任何 run 失败 / resume 失败都经 Toast 可见。

5. **清理调试 console.log**：编码阶段移除 use-ag-ui-chat.ts 和 index.tsx 中早期加的 `console.log('[FAiChat]')` 调试埋点（sendMessage invoked、runAgent 调用/resolve/reject、RUN_STARTED/FINISHED 等），只保留 `console.error('[FAiChat] RUN_ERROR')` 这类错误日志。

6. **输入框 UI 锁定扩 waiting（ADR-005 §3）**：`AIChatInput` 的 `generating` prop 从 `generating` 改为 `inputLocked = generating || runState === 'waiting'`。`waiting` 态 `generating=false` 但必须禁用输入框（后端会 422 拒绝普通消息），仅靠 sendMessage 防重入静默拦截不够——用户能打字却发不出，体验等同原 BUG。改后 `waiting` 态输入框直接置灰，答案只能经 AskUserCard 提交。
