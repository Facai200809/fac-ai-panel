// chat 业务编排：会话列表/创建/查单条（转调 apis）+ createAgent 构造两段式 ChatAgent。
// service 只负责「业务编排」与「构造可用 agent」，不感知 ag-ui 事件内容（事件归 FAiChat），
// 也不读 auth-store（token 由 pages 注入，保持可单测）。决策依据：ADR-003、ADR-004 §5/§7、ADR-006。
import { ChatAgent } from './chat-agent';
import type {
  Conversation,
  CreateConversationRequest,
  UpdateConversationRequest,
  MessageRecord,
} from '@/schemas/chat';
import type { ChatAgentSurface } from '@/schemas/agent';
import type { PaginatedResult } from '@/schemas/common';
import { conversationApi } from '@/apis/conversation';
import { messageApi } from '@/apis/message';

/** 默认模型（后端 createConversation 必填 model，前端给默认值，后续接入模型选择 UI 后改显式传入） */
const DEFAULT_MODEL = 'gpt-4o-mini';

/** 列表查询参数（透传给 apis/conversation.ts） */
interface ListConversationsParams {
  page?: number;
  per_page?: number;
}

/** createAgent 附加选项 */
interface CreateAgentOptions {
  /** 惰性建会话成功后回调（pages 用它把新会话挂进 store 列表并高亮） */
  onConversationCreated?: (conv: Conversation) => void;
  /** 会话绑定的模型（超管配置的 model_id，经 pages 从 modelService.listOptions() 选中注入；覆盖 DEFAULT_MODEL） */
  model?: string;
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

  /** 更新会话（仅传需要变更的字段，title 用于重命名） */
  async updateConversation(id: string, req: UpdateConversationRequest): Promise<Conversation> {
    return conversationApi.update(id, req);
  },

  /** 删除会话 */
  async deleteConversation(id: string): Promise<Conversation> {
    return conversationApi.remove(id);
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
   * 构造并返回 ChatAgent（两段式传输：GET 建 SSE 通道 + POST 仅发送）。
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
      // 闭包捕获 options.model：惰性建会话时用选中模型（覆盖 DEFAULT_MODEL），chat-agent.ts 零感知 model
      createConversation: () => chatService.createConversation(options?.model ? { model: options.model } : undefined),
      onConversationCreated: options?.onConversationCreated,
    });
  },
};

export { chatService, DEFAULT_MODEL };
export type { ListConversationsParams, CreateAgentOptions };
