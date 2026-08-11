// chat 业务编排层：会话/消息 CRUD（转调 apis）+ createAgent() 构造 HttpAgent。
// service 只负责「构造可用 agent」与业务编排，不感知 ag-ui 事件内容——
// 事件订阅 / 映射 / 状态机全归 FAiChat 组件（ADR-002）。
import { HttpAgent } from '@ag-ui/client';
import type { AbstractAgent } from '@ag-ui/client';
import type {
  Conversation,
  ChatMessage,
  CreateConversationResponse,
} from '@/schemas/chat';
import { chatApi } from '@/apis/chat';

const chatService = {
  /** 会话列表 */
  async listConversations(): Promise<Conversation[]> {
    return chatApi.fetchConversationList();
  },

  /** 某会话的持久化历史消息 */
  async getMessages(conversationId: string): Promise<ChatMessage[]> {
    return chatApi.fetchMessages(conversationId);
  },

  /** 新建会话，返回完整会话对象（补齐列表所需 messageCount 字段） */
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
