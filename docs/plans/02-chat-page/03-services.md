# 步骤 03：services 业务编排层

> 文件：`src/services/chat.ts`
> 依赖：[步骤 01](./01-schemas.md)（schemas）、[步骤 02](./02-apis.md)（apis）、`@ag-ui/client`

---

## 目标

封装 chat 业务编排：会话/消息 CRUD（转调 apis）与 `createAgent()`——构造并返回 `HttpAgent`（`AbstractAgent`），其 `runAgent` 封装流式发送端点的 ag-ui 事件流订阅。错误用 `throw new Error` 上抛，事件解析归 `FAiChat` 组件消费（service 不感知 ag-ui 事件）。

---

## 模块结构

```
src/services/
└── chat.ts    ← chatService：业务编排 + createAgent() 构造 HttpAgent
```

---

## 核心定义

### `src/services/chat.ts`

```ts
import { HttpAgent } from '@ag-ui/client';
import type { AbstractAgent } from '@ag-ui/client';
import type {
  Conversation,
  ChatMessage,
  CreateConversationResponse,
} from '@/schemas/chat';
import { chatApi } from '@/apis/chat';

// ════════════════════════════════════════════
// chatService：业务编排层
// ════════════════════════════════════════════

const chatService = {
  /** 会话列表 */
  async listConversations(): Promise<Conversation[]> {
    return chatApi.fetchConversationList();
  },

  /** 某会话的持久化历史消息 */
  async getMessages(conversationId: string): Promise<ChatMessage[]> {
    return chatApi.fetchMessages(conversationId);
  },

  /** 新建会话，返回完整会话对象（补齐列表所需字段） */
  async createConversation(title?: string): Promise<Conversation> {
    const res: CreateConversationResponse = await chatApi.createConversation(
      title ? { title } : {},
    );
    return {
      id: res.id,
      title: res.title,
      createdAt: res.createdAt,
      updatedAt: res.updatedAt,
      messageCount: 0,
    };
  },

  /** 删除会话 */
  async removeConversation(id: string): Promise<void> {
    return chatApi.deleteConversation(id);
  },

  /** 停止生成（通知后端释放服务端资源；客户端中止由 FAiChat 经 agent.abortRun() 完成） */
  async stopGeneration(conversationId: string): Promise<void> {
    return chatApi.stopGenerate(conversationId);
  },

  /**
   * 构造并返回 AbstractAgent（HttpAgent），封装流式发送端点。
   *
   * - url：POST /chat/conversations/:id/messages（SSE + ag-ui 事件流）
   * - threadId：会话 ID，透传给 ag-ui 上下文
   * - pages 拿到 agent 后注入 FAiChat，由组件内部 runAgent 订阅事件、做事件→Message 映射
   * - service 不感知事件内容，只负责「构造可用 agent」
   *
   * @ag-ui/client@0.0.57
   */
  createAgent(conversationId: string): AbstractAgent {
    return new HttpAgent({
      url: chatApi.messagesStreamUrl(conversationId),
      threadId: conversationId,
      // headers: 鉴权头占位（接入登录态后由 service 注入）
    });
  },
};

export { chatService };
```

> `HttpAgent` 构造签名（`@ag-ui/client@0.0.57`）：`new HttpAgent({ url, headers?, fetch?, threadId?, ... })`；`runAgent(parameters?, subscriber?)` 返回 `Promise<RunAgentResult>`。

---

## 调用关系

```
schemas/chat.ts ──┐
apis/chat.ts ─────┤
@ag-ui/client ────┤
                  ▼
          services/chat.ts (chatService)
                  │
      ┌───────────┼──────────────────────┐
      ▼           ▼                      ▼
 listConversations  getMessages      createAgent(conversationId)
 createConversation removeConversation     │
 stopGeneration                           │
      │                                   ▼
      ▼                          new HttpAgent({ url, threadId })
 stores/chat.ts                          │
 （转调 CRUD）                            ▼
                                 pages/chat → 注入 FAiChat
                                 FAiChat 内部 agent.runAgent() 订阅 SSE 事件流
```

---

## 设计要点

1. **service 只构造 agent，不消费事件**：`createAgent` 返回 `HttpAgent`，事件订阅 / 映射 / 状态机全归 `FAiChat` 组件（ADR-002）。service 保持纯净，可独立单测（mock `chatApi`）。
2. **流式端点与 axios 同源**：`HttpAgent.url` 取自 `chatApi.messagesStreamUrl()`，与 axios 实例共用 `API_BASE_URL`，保证 Vite 代理 / 鉴权一致。
3. **createConversation 补齐列表字段**：后端新建接口返回 `CreateConversationResponse`（无 `messageCount`），service 补 `messageCount: 0` 转成完整 `Conversation`，store 列表可直接用。
4. **stopGeneration 双轨**：客户端中止（`agent.abortRun()`）由 `FAiChat` 内部完成；服务端资源释放经 `chatService.stopGeneration()`。pages 在 `onRunStateChange` 为 `cancelled` 时可选调 service（见步骤 05）。
5. **错误上抛不捕获**：CRUD 直接 `return chatApi.xxx()`，网络 / 业务错误已由 axios 拦截器规范化为 `Error`，service 不重复 try-catch（coding-rule §3）。`createAgent` 是同步构造，无错误路径。
