// Skill 接口路径声明：分页列表 / 查单条详情 / 删除。经 axios，后端裸返回。
// 注意：openapi 无 skill 的 create / enable / disable 端点（skill 由文件系统导入），故不提供。
// 决策依据：ADR-008 §2、ADR-003。
import type { SkillApiDTO } from '@/schemas/skill';
import type { PaginatedResult } from '@/schemas/common';
import { http } from './base';

const SKILL_PATHS = {
  list: '/skill/list',
  one: (id: string) => `/skill/${id}`,
} as const;

/** 列表查询参数（openapi GET /skill/list） */
interface SkillListParams {
  /** 页码（从 1 开始，与项目既有约定一致） */
  page?: number;
  /** 每页数量 */
  per_page?: number;
}

const skillApi = {
  /**
   * 分页查询 skill 列表（openapi GET /skill/list）。
   * 数据边界防御：items 非数组时降级为空数组，避免脏数据崩溃（对齐 mcp.ts / message.ts 模式）。
   */
  list(params?: SkillListParams): Promise<PaginatedResult<SkillApiDTO>> {
    return http
      .get<PaginatedResult<SkillApiDTO>>(SKILL_PATHS.list, { params })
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

  /** 查询单条 skill 详情（openapi GET /skill/{id}） */
  getById(id: string): Promise<SkillApiDTO> {
    return http.get<SkillApiDTO>(SKILL_PATHS.one(id)).then((r) => r.data);
  },

  /** 删除 skill（openapi DELETE /skill/{id}：软删 + 删文件目录，返回被删对象） */
  remove(id: string): Promise<SkillApiDTO> {
    return http.delete<SkillApiDTO>(SKILL_PATHS.one(id)).then((r) => r.data);
  },
};

export { skillApi, SKILL_PATHS };
export type { SkillListParams };