// chat 两段式传输端点 URL 构造（ADR-006 / ADR-026）。
// 全部经 ChatAgent 自身 fetch 消费（不走 axios，鉴权头由 agent 显式注入，对齐 HttpAgent 现状与 ADR-004 §7）。
// 决策依据：docs/external/openapi.yaml（POST /chat 纯触发 + GET /chat/stream SSE + POST /chat/stop）。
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