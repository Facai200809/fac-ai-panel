# 步骤 05：pages 页面接线（汇聚点）

> 文件：`src/pages/chat/index.tsx`、`src/pages/chat/message-adapter.ts`、`src/pages/chat/index.module.less`
> 依赖：[步骤 01](./01-schemas.md)、[步骤 03](./03-services.md)、[步骤 04](./04-stores.md)、已实现的 `components/f-ai-chat`（ADR-002）

---

## 目标

把 chat 页面从「3-FCard 骨架」落地为「`FAiChat` 流式对话（左）+ 会话历史 `List`（右）」的完整功能页。pages 负责：构造 `AbstractAgent`（经 service）注入 `FAiChat`、把 domain 历史消息适配为 `initialMessages`、渲染历史区会话切换、调整网格布局。

---

## 模块结构

```
src/pages/chat/
├── index.tsx            ← ChatPage 主组件：agent 构造 + FAiChat 接线 + 历史 List
├── message-adapter.ts   ← 纯函数：domain ChatMessage[] → Semi Message[]（initialMessages）
└── index.module.less    ← 网格布局调整（左跨全高 = FAiChat，右跨全高 = 历史）
```

---

## 核心定义

### `src/pages/chat/message-adapter.ts`

```ts
import type { ChatMessage } from '@/schemas/chat';
// Semi Message 类型从 lib/es 深路径导入（包 exports 已声明，类型稳定）
import type { Message as SemiMessage } from '@douyinfe/semi-ui/lib/es/aiChatDialogue';

/**
 * domain ChatMessage[]（持久化历史）→ Semi Message[]（FAiChat initialMessages）。
 * 只做形状适配，不耦合业务逻辑——schemas 不引入 Semi 类型，适配归 pages。
 */
function adaptMessages(messages: ChatMessage[]): SemiMessage[] {
  return messages.map((m) => ({
    id: m.id,
    role: m.role,
    // ChatMessage.content 为纯文本，Semi Message.content 接受 string
    content: m.content,
    // 历史消息均为终态（completed / failed / cancelled），status 直接透传
    status: m.status,
  }));
}

export { adaptMessages };
```

### `src/pages/chat/index.tsx`

```tsx
import React, { useEffect, useMemo } from 'react';
import { List, Empty, Spin, Typography } from '@douyinfe/semi-ui';
import styles from './index.module.less';
import FCard from '@/components/f-card';
import FAiChat from '@/components/f-ai-chat';
import type { FAiChatProps } from '@/components/f-ai-chat';
import { chatService } from '@/services/chat';
import { useChatStore } from '@/stores/chat';
import type { Conversation } from '@/schemas/chat';
import { adaptMessages } from './message-adapter';

const ChatPage: React.FC = () => {
  // ── store ──
  const {
    conversations,
    activeConversationId,
    messages,
    loadingConversations,
    loadingMessages,
    init,
    selectConversation,
    createConversation,
    removeConversation,
  } = useChatStore();

  // ── 挂载加载会话列表 ──
  useEffect(() => {
    void init();
  }, [init]);

  // ── agent 随会话切换重建（service 构造 HttpAgent）──
  const agent = useMemo(
    () => (activeConversationId ? chatService.createAgent(activeConversationId) : null),
    [activeConversationId],
  );

  // ── 历史消息适配为 FAiChat initialMessages ──
  const initialMessages = useMemo(() => adaptMessages(messages), [messages]);

  // ── 运行状态观测：cancelled 时通知后端释放资源（可选）──
  const handleRunStateChange: FAiChatProps['onRunStateChange'] = (state) => {
    if (state === 'cancelled' && activeConversationId) {
      void chatService.stopGeneration(activeConversationId);
    }
  };

  return (
    <div className={styles.container}>
      {/* 左：对话 + 输入（FAiChat 一体承载，跨全高） */}
      <FCard className={styles.chatArea}>
        {loadingMessages ? (
          <div className={styles.center}><Spin /></div>
        ) : agent ? (
          // key 随会话切换 → 重挂载组件 + 新 agent + 新 initialMessages
          <FAiChat
            key={activeConversationId}
            agent={agent}
            initialMessages={initialMessages}
            onRunStateChange={handleRunStateChange}
            placeholder="输入消息，Enter 发送"
          />
        ) : (
          <div className={styles.center}><Empty description="选择或新建会话开始对话" /></div>
        )}
      </FCard>

      {/* 右：会话历史（跨全高） */}
      <FCard className={styles.history} title="对话历史">
        {loadingConversations ? (
          <div className={styles.center}><Spin /></div>
        ) : (
          <List<Conversation>
            dataSource={conversations}
            renderItem={(item) => (
              <List.Item
                className={item.id === activeConversationId ? styles.activeItem : undefined}
                onDoubleClick={() => void selectConversation(item.id)}
                main={
                  <div>
                    <Typography.Text strong>{item.title}</Typography.Text>
                    <Typography.Text type="tertiary" size="small">
                      {new Date(item.updatedAt).toLocaleString()}
                    </Typography.Text>
                  </div>
                }
              />
            )}
            header={
              <a onClick={() => void createConversation()}>+ 新建会话</a>
            }
            emptyContent={<Empty description="暂无会话" />}
          />
        )}
      </FCard>
    </div>
  );
};

export default ChatPage;
```

### `src/pages/chat/index.module.less`（布局调整）

```less
@import '@/assets/style/mixin.less';

.container {
  .full();
  /* 两栏：左 FAiChat（跨全高）右 历史（跨全高） */
  .grid-box(minmax(0, 4fr) minmax(200px, 1fr), var(--spacing-medium), 0);
}

.chat-area {
  .grid-child-row(1, 2);
  .grid-child-column(1, 2);
}

.history {
  .grid-child-row(1, 2);
  .grid-child-column(2, 3);
}

.center {
  .full();
  .flex-center();
}

.active-item {
  background-color: var(--semi-color-primary-light-default);
}
```

> mixin 的 `grid-box` / `grid-child-*` / `full` / `flex-center` 签名以 `@/assets/style/mixin.less` 实际定义为准；编码时核实行列参数。

> Semi `List` / `List.Item` 的 `renderItem` / `main` / `header` / `emptyContent` 等 props **编码时用 Semi MCP 核实**（domain-extra-rule §3），不凭记忆臆测。

---

## 调用关系

```
useChatStore (state + actions)
       │
       ├─ activeConversationId ──→ useMemo ──→ chatService.createAgent(id) ──→ HttpAgent
       │                                                                  │
       ├─ messages ──→ adaptMessages ──→ initialMessages                    │
       │                                  │                                 │
       ▼                                  ▼                                 ▼
  List<Conversation>                <FAiChat key={id} agent initialMessages onRunStateChange>
  (历史区渲染)                        │
  │ selectConversation               │ 内部 agent.runAgent() → SSE 事件流
  │ createConversation               │ 内部事件→Message 状态机
  │ removeConversation               │ onRunStateChange('cancelled') → chatService.stopGeneration
  ▼                                  │
  store actions → service            ▼
                                Semi AIChatDialogue + AIChatInput
```

---

## 设计要点

1. **会话切换重挂载**：`<FAiChat key={activeConversationId} />`，切换会话即销毁旧组件（含旧 agent + 流式状态）并新建。避免受控模式双写 store，契合「store 不持流式状态」边界。`FAiChat` 卸载时若仍在 running 会自动 `abortRun()`（见 spec/f-ai-chat.md），无泄漏。
2. **agent 构造在 pages**：`chatService.createAgent()` 返回 `HttpAgent`，pages 经 `useMemo` 随会话 ID 重建后注入 `FAiChat`。组件不自行构造业务 agent（契约要求），pages 不感知 SSE 细节。
3. **消息适配归 pages**：`message-adapter.ts` 是 domain → Semi 的唯一接触点。`ChatMessage` 字段已贴近 Semi `Message`，转换是字段 pick；运行中的 ag-ui 适配由 `FAiChat` 内部处理，pages 不感知。
4. **onRunStateChange 通知后端停止**：客户端中止（`agent.abortRun()`）由 `FAiChat` 内部完成；pages 在状态变 `cancelled` 时额外调 `chatService.stopGeneration()` 释放服务端资源。非每次状态变更都调，只在 `cancelled` 触发。
5. **agent 为 null 的空态**：无激活会话时 `FAiChat` 无法渲染（`agent` 必填），用 `Empty` 引导用户新建/选择会话。`loadingMessages` 时显示 `Spin`，避免历史未加载就渲染空对话。
6. **Semi 组件 API 用 MCP 核实**：`List` / `List.Item` / `Typography` / `Spin` / `Empty` 的 props 编码时经 Semi MCP 确认（domain-extra-rule §3），本计划只给结构意图，不锁定确切 prop 名。
7. **布局简化**：原 3-FCard（对话 / 输入 / 历史）两行网格，现为两栏（FAiChat 含对话+输入跨左全高 / 历史跨右全高），更贴合 `FAiChat` 一体化结构。
