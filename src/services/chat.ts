// chat 业务编排：会话列表/创建/查单条（转调 apis）+ createAgent(id, token) 构造 HttpAgent。
// service 只负责「业务编排」与「构造可用 agent」，不感知 ag-ui 事件内容（事件归 FAiChat），
// 也不读 auth-store（token 由 pages 注入，保持可单测）。决策依据：ADR-003、ADR-004 §5/§7。
import { HttpAgent } from '@ag-ui/client';
import type { AbstractAgent } from '@ag-ui/client';
import type {
  Conversation,
  CreateConversationRequest,
  MessageRecord,
} from '@/schemas/chat';
import type { PaginatedResult } from '@/schemas/common';
import { chatApi } from '@/apis/chat';
import { conversationApi } from '@/apis/conversation';
import { messageApi } from '@/apis/message';

/** 默认模型（后端 createConversation 必填 model，前端给默认值，后续接入模型选择 UI 后改显式传入） */
const DEFAULT_MODEL = 'gpt-4o-mini';

/** 列表查询参数（透传给 apis/conversation.ts） */
interface ListConversationsParams {
  page?: number;
  per_page?: number;
}

const chatService = {
  /**
   * 会话列表（分页）。首屏取首页（page=1，per_page 默认 50）。
   * 返回 PaginatedResult<Conversation>，store 持有 items。
   */
  async listConversations(params?: ListConversationsParams): Promise<PaginatedResult<Conversation>> {
    return conversationApi.fetchList({
      page: params?.page ?? 1,
      per_page: params?.per_page ?? 50,
    });
  },

  /** 查询单条会话 */
  async getConversation(id: string): Promise<Conversation> {
    return conversationApi.fetchOne(id);
  },

  /**
   * 会话历史消息（分页）。取首页（page=1，per_page 默认 100 覆盖常规对话长度）。
   * 返回 PaginatedResult<MessageRecord>，store 持有 items。
   */
  async listMessages(conversationId: string): Promise<PaginatedResult<MessageRecord>> {
    return messageApi.fetchList({
      conversation_id: conversationId,
      page: 1,
      per_page: 100,
    });
  },

  /**
   * 新建会话。后端 title + model 必填：
   * - title 缺省给默认值「新会话」+ 时间戳
   * - model 缺省取 DEFAULT_MODEL
   * 调用方也可显式传入完整 req 覆盖默认。
   */
  async createConversation(req?: Partial<CreateConversationRequest>): Promise<Conversation> {
    const payload: CreateConversationRequest = {
      title: req?.title ?? `新会话 ${Date.now()}`,
      model: req?.model ?? DEFAULT_MODEL,
      ...(req?.system_prompt !== undefined ? { system_prompt: req.system_prompt } : {}),
    };
    return conversationApi.create(payload);
  },

  /**
   * 构造并返回 AbstractAgent（HttpAgent），封装 POST /chat 流式端点 + 鉴权。
   *
   * - url：chatApi.chatStreamUrl()（POST /chat，SSE + ag-ui 事件流）
   * - threadId：会话 ID（= conversation_id 十进制字符串），透传给 ag-ui 上下文
   * - headers：注入 Authorization: Bearer <token>（token 由 pages 从 auth-store 取传入；
   *   HttpAgent 不走 axios，故鉴权头在此显式注入，不复用 axios 拦截器）
   *
   * pages 拿到 agent 后注入 FAiChat，由组件内部 runAgent 订阅事件。
   * service 不感知事件内容，只负责「构造可用 agent + 鉴权」。
   *
   * @ag-ui/client@0.0.57
   */
  createAgent(conversationId: string, token: string): AbstractAgent {
    return new HttpAgent({
      url: chatApi.chatStreamUrl(),
      threadId: conversationId,
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
  },
};

export { chatService, DEFAULT_MODEL };
export type { ListConversationsParams };
