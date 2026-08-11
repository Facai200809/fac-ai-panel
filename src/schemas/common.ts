// 通用跨领域类型。叶子模块，无逻辑无副作用，禁止 import 任何上层。
// 适配后端 openapi（docs/external/openapi.yaml）的分页契约。

/**
 * 分页查询结果（对应 openapi PaginatedResult）。
 * 后端裸返回，不经 ApiResponse 包装。
 */
interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  per_page: number;
  total_pages: number;
}

export type { PaginatedResult };
