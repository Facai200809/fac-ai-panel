# 步骤 02：apis/chat.ts 两段式端点

> 文件：`src/apis/chat.ts`
> 依赖：[步骤 01](./01-schemas-and-deps.md)（类型已就绪）

---

## 目标

把 `apis/chat.ts` 从「单 POST 流式 URL 构造」改为两段式端点 URL 构造：POST /chat（发送）、GET /chat/stream?conversation_id（事件通道）、POST /chat/stop（协作式停止）、GET /chat/health（可选心跳）。

---

## 模块结构

```
src/apis/chat.ts   [改造] CHAT_PATHS 增 stream/stop/health；chatStreamUrl 增必填 conversation_id
```

---

## 核心定义

```typescript
// chat 两段式传输端点 URL 构造（ADR-006 / ADR-026）。
// 全部经 ChatAgent 自身 fetch 消费（不走 axios，鉴权头由 agent 显式注入，对齐 HttpAgent 现状与 ADR-004 §7）。
import { API_BASE_URL } from './base';

const CHAT_PATHS = {
  /** 发送端点（POST，纯触发，返回 ChatAcceptResponse） */
  chat: '/chat',
  /** 事件通道（GET，SSE；conversation_id 必填，不支持空值隐式建会话） */
  stream: '/chat/stream',
  /** 协作式停止（POST，幂等） */
  stop: '/chat/stop',
  /** 可用性探测（GET，前端心跳，本期仅声明） */
  health: '/chat/health',
} as const;

const chatApi = {
  /** POST /chat 发送端点完整 URL（供 ChatAgent POST run/resume） */
  chatRunUrl(): string {
    return `${API_BASE_URL}${CHAT_PATHS.chat}`;
  },

  /** GET /chat/stream SSE 通道完整 URL（conversation_id 必填，URL 编码） */
  chatStreamUrl(conversationId: string): string {
    return `${API_BASE_URL}${CHAT_PATHS.stream}?conversation_id=${encodeURIComponent(conversationId)}`;
  },

  /** POST /chat/stop 停止端点完整 URL（供 ChatAgent.abortRun） */
  chatStopUrl(): string {
    return `${API_BASE_URL}${CHAT_PATHS.stop}`;
  },
};

export { chatApi, CHAT_PATHS };
```

> `chatStreamUrl` 的签名从「无参」变为「必填 conversationId」，移除旧 `chatStreamUrl()`（原供 HttpAgent 无参构造）。

---

## 调用关系

```
apis/chat.ts
  └──► services/chat-agent.ts   （chatRunUrl / chatStreamUrl(conversationId) / chatStopUrl）
```

---

## 设计要点

1. **URL 只构造、不发起**：与现状一致（HttpAgent 时代 apis 也只给 URL），fetch/鉴权/错误归一全在 ChatAgent，apis 层保持「接口路径声明」单一职责。
2. **`conversation_id` 进 query 而非路径**：对齐 openapi `ChatStreamQuery`（`parameter_in = Query`），URL 编码防注入。
3. **health 仅声明**：`GET /chat/health` 是后端提供的心跳探测，本期无消费方，只进 `CHAT_PATHS` 常量声明，不提供 URL 方法（YAGNI，避免未使用代码）。
