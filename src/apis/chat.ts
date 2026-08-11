// chat 接口路径声明：会话/消息 CRUD + 流式端点 URL 构造。
// 会话/消息类走 axios RESTful；流式端点提供 URL 供 HttpAgent（fetch+SSE）消费。
import type {
  ConversationListResponse,
  MessageListResponse,
  CreateConversationRequest,
  CreateConversationResponse,
} from '@/schemas/chat';
import { http, API_BASE_URL } from './base';

// 路径常量（集中管理，后端路径变更只改此处）
const CHAT_BASE = '/chat';

const CHAT_PATHS = {
  conversations: `${CHAT_BASE}/conversations`,
  conversation: (id: string) => `${CHAT_BASE}/conversations/${id}`,
  messages: (id: string) => `${CHAT_BASE}/conversations/${id}/messages`,
  stop: (id: string) => `${CHAT_BASE}/conversations/${id}/stop`,
} as const;

const chatApi = {
  /**
   * 会话列表。
   * 数据边界防御：假设接口在开发期可能返回非 JSON（如 vite SPA fallback 的 HTML），
   * 非数组降级为空数组，避免脏数据污染 store / List 组件。
   */
  fetchConversationList(): Promise<ConversationListResponse> {
    return http
      .get<ConversationListResponse>(CHAT_PATHS.conversations)
      .then((r) => (Array.isArray(r.data) ? r.data : []));
  },

  /** 某会话的消息列表（同上，非数组降级为空数组） */
  fetchMessages(conversationId: string): Promise<MessageListResponse> {
    return http
      .get<MessageListResponse>(CHAT_PATHS.messages(conversationId))
      .then((r) => (Array.isArray(r.data) ? r.data : []));
  },

  /** 新建会话 */
  createConversation(req: CreateConversationRequest): Promise<CreateConversationResponse> {
    return http
      .post<CreateConversationResponse>(CHAT_PATHS.conversations, req)
      .then((r) => r.data);
  },

  /** 删除会话 */
  deleteConversation(id: string): Promise<void> {
    return http.delete(CHAT_PATHS.conversation(id)).then(() => undefined);
  },

  /** 停止生成（通知后端中止当前 run 的服务端资源） */
  stopGenerate(conversationId: string): Promise<void> {
    return http.post(CHAT_PATHS.stop(conversationId)).then(() => undefined);
  },

  /**
   * 流式发送端点 URL（HttpAgent 直接消费）。
   * 发送（生成）走 SSE/ag-ui，经 HttpAgent 的 fetch + SSE，不经 axios。
   * service.createAgent() 用此 URL 构造 HttpAgent。
   */
  messagesStreamUrl(conversationId: string): string {
    return `${API_BASE_URL}${CHAT_PATHS.messages(conversationId)}`;
  },
};

export { chatApi, CHAT_PATHS };
