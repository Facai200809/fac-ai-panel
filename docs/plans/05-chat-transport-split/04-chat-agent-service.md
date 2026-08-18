# 步骤 04：services/chat.ts createAgent 接入

> 文件：`src/services/chat.ts`（改造）、`src/test/integration/chat-service.test.ts`（改造）
> 依赖：[步骤 03](./03-chat-agent-transport.md)（ChatAgent）

---

## 目标

`chatService.createAgent` 从构造 `HttpAgent` 改为构造 `ChatAgent`（threadId 可空 = 草稿态），并注入惰性建会话能力与创建回调；移除 `@ag-ui/client` 的运行时 import；集成测试迁移。

---

## 模块结构

```
src/services/chat.ts                 [改造] createAgent 返回 ChatAgentSurface；移除 HttpAgent
src/test/integration/chat-service.test.ts [改造] createAgent 断言 ChatAgent 构造参数
```

---

## 核心定义

```typescript
// services/chat.ts（改动部分）
// 移除：import { HttpAgent } from '@ag-ui/client'; import type { AbstractAgent } from '@ag-ui/client';
// 新增：
import { ChatAgent } from './chat-agent';
import type { ChatAgentOptions } from './chat-agent';
import type { ChatAgentSurface } from '@/schemas/agent';

/** createAgent 附加选项 */
interface CreateAgentOptions {
  /** 惰性建会话成功后回调（pages 用它把新会话挂进 store 列表并高亮） */
  onConversationCreated?: (conv: Conversation) => void;
}

const chatService = {
  // …既有 listConversations / getConversation / listMessages / createConversation 不变…

  /**
   * 构造并返回 ChatAgent（两段式传输：GET 建通道 + POST 发送）。
   *
   * - conversationId：会话 ID；**可传 null**（草稿态）——首条消息发送时 agent 内部
   *   先经 chatService.createConversation() 惰性建会话（默认 title/model 同 createConversation）
   * - token：Bearer 鉴权头，由 pages 从 auth-store 取传入（ADR-004 §7，不走 axios）
   * - onConversationCreated：惰性建会话成功后回调（页面把新会话挂进列表 + 高亮）
   *
   * pages 拿到 agent 后注入 FAiChat（key 随 chatKey 重挂载 = 重建 agent = 重建通道）。
   */
  createAgent(conversationId: string | null, token: string, options?: CreateAgentOptions): ChatAgentSurface {
    return new ChatAgent({
      threadId: conversationId,
      token,
      // 注入业务默认实现（闭包引本文件 createConversation，避免 chat-agent.ts 反向依赖本文件形成循环）
      createConversation: () => chatService.createConversation(),
      onConversationCreated: options?.onConversationCreated,
    });
  },
};
```

> 集成测试迁移要点（`chat-service.test.ts`）：
> - 移除 `vi.mock('@ag-ui/client', …)` 与 `HttpAgent` 断言
> - `createAgent` 测试改为断言 `ChatAgent` 实例表面：`threadId`、`isRunning=false`、`runAgent/abortRun/connect/dispose/setSubscriber/addMessage/setMessages` 存在；草稿态 `createAgent(null, token)` 的 `threadId === null`
> - 补一条：`createAgent('c1', 'jwt-abc')` 的 `threadId === 'c1'`（token 不暴露在表面，鉴权在内部组装，无需断言 header）

---

## 调用关系

```
services/chat.ts
  ├──► services/chat-agent.ts（ChatAgent / ChatAgentOptions）
  ├──► schemas/agent（ChatAgentSurface）
  └──► pages/chat/index.tsx（createAgent(chatKey, token, { onConversationCreated })）
```

---

## 设计要点

1. **循环依赖规避**：ChatAgent 不 import chatService（services 同模块互引会形成环：chat.ts → chat-agent.ts → chat.ts）；改为构造时注入 `createConversation` 闭包，职责归置清晰。
2. **`threadId` 可空即草稿**：`createAgent(null, token)` 直接可用，首条消息发送时 agent 内部完成「建会话 → 开通道 → 发送」三步串联（ADR-006 决策 1 时序），pages 无需感知时序细节。
3. **移除 HttpAgent 的同时消除 `@ag-ui/client` 唯一运行时依赖点**（ADR-006 决策 3）：services 不再 import client 包，集成测试同步迁移。
