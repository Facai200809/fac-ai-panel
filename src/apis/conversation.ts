// 会话接口路径声明：列表（分页）/ 创建 / 查单条 / 更新 / 删除。经 axios，后端裸返回（无 ApiResponse 包装）。
// 决策依据：ADR-003 §4/§5/§7。
import type {
  Conversation,
  CreateConversationRequest,
  UpdateConversationRequest,
} from '@/schemas/chat';
import type { PaginatedResult } from '@/schemas/common';
import { http } from './base';

const CONVERSATION_PATHS = {
  list: '/conversation/list',
  create: '/conversation/create',
  one: (id: string) => `/conversation/${id}`,
} as const;

/** 列表查询参数（openapi GET /conversation/list） */
interface FetchListParams {
  /** 页码（从 1 开始） */
  page?: number;
  /** 每页数量（1-200） */
  per_page?: number;
  /** 可选过滤字段（等值匹配） */
  user_id?: string;
}

const conversationApi = {
  /**
   * 分页查询会话列表。返回 PaginatedResult<Conversation>。
   * 数据边界防御：后端裸返回结构在开发期可能异常（如 vite SPA fallback 的 HTML），
   * items 非数组时降级为空数组，数值字段缺失时降级为 0，避免脏数据污染 store / List 组件。
   */
  fetchList(params?: FetchListParams): Promise<PaginatedResult<Conversation>> {
    return http
      .get<PaginatedResult<Conversation>>(CONVERSATION_PATHS.list, { params })
      .then((r) => {
        const data = r.data;
        return {
          items: Array.isArray(data?.items) ? data.items : [],
          total: data?.total ?? 0,
          page: data?.page ?? 0,
          per_page: data?.per_page ?? 0,
          total_pages: data?.total_pages ?? 0,
        };
      });
  },

  /** 查询单条会话 */
  fetchOne(id: string): Promise<Conversation> {
    return http.get<Conversation>(CONVERSATION_PATHS.one(id)).then((r) => r.data);
  },

  /** 创建会话（title + model 必填） */
  create(req: CreateConversationRequest): Promise<Conversation> {
    return http.post<Conversation>(CONVERSATION_PATHS.create, req).then((r) => r.data);
  },

  /** 更新会话（所有字段可选，未提供的不更新） */
  update(id: string, req: UpdateConversationRequest): Promise<Conversation> {
    return http.put<Conversation>(CONVERSATION_PATHS.one(id), req).then((r) => r.data);
  },

  /** 删除会话 */
  remove(id: string): Promise<Conversation> {
    return http.delete<Conversation>(CONVERSATION_PATHS.one(id)).then((r) => r.data);
  },
};

export { conversationApi, CONVERSATION_PATHS };
export type { FetchListParams };
