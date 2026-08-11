// chat 流式发送端点 URL 构造。POST /chat 走 HttpAgent（fetch+SSE），不经 axios。
// 会话类 CRUD 见 ./conversation；鉴权头由 services/chat.ts 构造 HttpAgent 时注入。
// 决策依据：ADR-003 §8、ADR-004 §7。
import { API_BASE_URL } from './base';

const CHAT_PATHS = {
  /** ag-ui 流式入口（单端点，threadId 在 body，路径不含 conversationId） */
  chat: '/chat',
} as const;

const chatApi = {
  /**
   * 构造 POST /chat 流式端点完整 URL（供 HttpAgent 直接 fetch+SSE 消费）。
   * 鉴权头由 services/chat.ts 构造 HttpAgent 时注入，此处只管 URL。
   */
  chatStreamUrl(): string {
    return `${API_BASE_URL}${CHAT_PATHS.chat}`;
  },
};

export { chatApi, CHAT_PATHS };
