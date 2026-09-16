// chat 业务编排：会话列表/创建/查单条（转调 apis）+ createAgent 构造两段式 ChatAgent。
// service 只负责「业务编排」与「构造可用 agent」，不感知 ag-ui 事件内容（事件归 FAiChat），
// 也不读 auth-store（token 由 pages 注入，保持可单测）。决策依据：ADR-003、ADR-004 §5/§7、ADR-006。
import { ChatAgent } from './chat-agent';
import type {
  Conversation,
  CreateConversationRequest,
  UpdateConversationRequest,
  MessageRecord,
  UploadFileResponse,
} from '@/schemas/chat';
import type { ChatAgentSurface } from '@/schemas/agent';
import type { PaginatedResult } from '@/schemas/common';
import { conversationApi } from '@/apis/conversation';
import { messageApi } from '@/apis/message';
import { uploadApi } from '@/apis/upload';

/** 列表查询参数（透传给 apis/conversation.ts） */
interface ListConversationsParams {
  page?: number;
  per_page?: number;
}

/** createAgent 附加选项 */
interface CreateAgentOptions {
  /** 惰性建会话成功后回调（pages 用它把新会话挂进 store 列表并高亮） */
  onConversationCreated?: (conv: Conversation) => void;
  /** 会话绑定的模型 model_id（超管配置，经 pages 从 modelService.listOptions() 选中注入；未选则不传，后端走 is_default 兜底） */
  model_id?: string;
  /** 会话绑定的 agent_id（可选，经 pages 从 agentService.listOptions() 选中注入；ADR-032 决策 1，惰性建会话时绑定） */
  agent_id?: string;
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

  /** 会话历史消息（分页）。取首页（page=1，per_page 默认 100 覆盖常规对话长度）。
   * 返回 PaginatedResult<MessageRecord>，store 持有 items。
   */
  async listMessages(conversationId: string): Promise<PaginatedResult<MessageRecord>> {
    return messageApi.fetchList({
      conversation_id: conversationId,
      page: 1,
      per_page: 100,
    });
  },

  /** 上传用户文件到会话工作空间（POST /upload/{conversation_id}）。返回 workspace 相对路径（file 块引用用）。 */
  async uploadConversationFile(conversationId: string, file: File): Promise<UploadFileResponse> {
    return uploadApi.upload(conversationId, file);
  },

  /**
   * 新建会话。title 缺省给默认值「新会话」+ 时间戳；model_id / agent_id / system_prompt 均按显式传入才注入：
   * - model_id 未选时不传（openapi CreateConversationRequest.model_id 可空，None = 后端 is_default 兜底；
   *   前端不再塞虚拟测试模型，避免把假 model_id 当真实数据下发）
   * - agent_id 可选（ADR-032 决策 1，绑定时注入）
   */
  async createConversation(req?: Partial<CreateConversationRequest>): Promise<Conversation> {
    const payload: CreateConversationRequest = {
      title: req?.title ?? `新会话 ${Date.now()}`,
      ...(req?.model_id !== undefined ? { model_id: req.model_id } : {}),
      ...(req?.system_prompt !== undefined ? { system_prompt: req.system_prompt } : {}),
      ...(req?.agent_id !== undefined ? { agent_id: req.agent_id } : {}),
    };
    return conversationApi.create(payload);
  },

  /**
   * 构造并返回 ChatAgent（两段式传输：GET 建 SSE 通道 + POST 仅发送）。
   *
   * - conversationId：会话 ID；**可传 null**（草稿态）——首条消息发送时 agent 内部
   *   先经 chatService.createConversation() 惰性建会话（默认 title 同 createConversation；model/agent 透传选中项）
   * - token：Bearer 鉴权头，由 pages 从 auth-store 取传入（ADR-004 §7，不走 axios）
   * - onConversationCreated：惰性建会话成功后回调（页面把新会话挂进列表 + 高亮）
   *
   * pages 拿到 agent 后注入 FAiChat；组件经 conversationId prop 驱动 agent.attach 切换会话（ADR-014，不再重建/重挂载）。
   */
  createAgent(conversationId: string | null, token: string, options?: CreateAgentOptions): ChatAgentSurface {
    return new ChatAgent({
      threadId: conversationId,
      token,
      // 闭包捕获 options.model_id / options.agent_id：惰性建会话时用选中模型与 agent 绑定（未选则不带），
      // chat-agent.ts 零感知 model_id/agent_id。
      createConversation: () => chatService.createConversation(createConversationOverrides(options)),
      onConversationCreated: options?.onConversationCreated,
    });
  },
};

/** 组装惰性建会话的覆盖项：仅当显式选中 model_id / agent_id 时注入，缺省回退 createConversation 默认值 */
function createConversationOverrides(options?: CreateAgentOptions): Partial<CreateConversationRequest> | undefined {
  const overrides: Partial<CreateConversationRequest> = {};
  if (options?.model_id) overrides.model_id = options.model_id;
  if (options?.agent_id) overrides.agent_id = options.agent_id;
  return Object.keys(overrides).length ? overrides : undefined;
}

export { chatService };
export type { ListConversationsParams, CreateAgentOptions };
