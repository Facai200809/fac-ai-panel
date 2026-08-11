// 消息接口路径声明：列表（分页，可按 conversation_id 过滤）/ 查单条。经 axios，后端裸返回。
// 决策依据：ADR-003 §4/§5/§7。
import type { MessageRecord } from '@/schemas/chat';
import type { PaginatedResult } from '@/schemas/common';
import { http } from './base';

const MESSAGE_PATHS = {
  list: '/message/list',
  one: (id: string) => `/message/${id}`,
} as const;

/** 列表查询参数（openapi GET /message/list） */
interface FetchListParams {
  /** 页码（从 1 开始） */
  page?: number;
  /** 每页数量（1-200） */
  per_page?: number;
  /** 按会话 ID 过滤（等值匹配） */
  conversation_id?: string;
}

const messageApi = {
  /**
   * 分页查询消息列表。返回 PaginatedResult<MessageRecord>。
   * 数据边界防御：items 非数组时降级为空数组，避免脏数据崩溃。
   */
  fetchList(params?: FetchListParams): Promise<PaginatedResult<MessageRecord>> {
    return http
      .get<PaginatedResult<MessageRecord>>(MESSAGE_PATHS.list, { params })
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

  /** 查询单条消息 */
  fetchOne(id: string): Promise<MessageRecord> {
    return http.get<MessageRecord>(MESSAGE_PATHS.one(id)).then((r) => r.data);
  },
};

export { messageApi, MESSAGE_PATHS };
export type { FetchListParams };
