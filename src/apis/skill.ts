// Skill 接口路径声明：分页列表 / 查单条详情 / 删除 / 上传(zip 异步) / 导入状态 / 启停 / 可见性。经 axios，后端裸返回。
// openapi 另提供 upload(上传新增)、{id}/enable|disable(启停)、{id}/visibility(可见性)，见 ADR-013。
// 决策依据：ADR-013、ADR-003。
import type {
  SkillApiDTO,
  SkillImportAcceptResponse,
  SkillImportStatusDto,
  SkillVisibility,
} from '@/schemas/skill';
import type { PaginatedResult } from '@/schemas/common';
import { http } from './base';

const SKILL_PATHS = {
  list: '/skill/list',
  one: (id: string) => `/skill/${id}`,
  upload: '/skill/upload',
  import: (id: string) => `/skill/import/${id}`,
  enable: (id: string) => `/skill/${id}/enable`,
  disable: (id: string) => `/skill/${id}/disable`,
  visibility: (id: string) => `/skill/${id}/visibility`,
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

  /**
   * 上传技能 zip 包并受理（openapi POST /skill/upload，multipart/form-data）：字段 file（单个 .zip）+ 可选 description。
   * 异步：受理后立即返回 {job_id, status:"accepted"}，解压/校验/落库由 worker 后台执行，用 getImportStatus(job_id) 轮询终态。
   * axios 对 FormData 自动设置 multipart/form-data 边界，不手动指定 Content-Type（否则丢 boundary）。
   */
  upload(file: File, description?: string): Promise<SkillImportAcceptResponse> {
    const formData = new FormData();
    formData.append('file', file);
    if (description) formData.append('description', description);
    return http
      .post<SkillImportAcceptResponse>(SKILL_PATHS.upload, formData)
      .then((r) => r.data);
  },

  /** 查询技能导入任务状态（openapi GET /skill/import/{id}，zip 异步轮询用） */
  getImportStatus(id: string): Promise<SkillImportStatusDto> {
    return http.get<SkillImportStatusDto>(SKILL_PATHS.import(id)).then((r) => r.data);
  },

  /** 启用/停用技能（openapi PUT /skill/{id}/enable|disable，返回更新后对象） */
  setEnabled(id: string, enabled: boolean): Promise<SkillApiDTO> {
    const path = enabled ? SKILL_PATHS.enable(id) : SKILL_PATHS.disable(id);
    return http.put<SkillApiDTO>(path).then((r) => r.data);
  },

  /** 设置技能可见性（openapi PATCH /skill/{id}/visibility，body { visible }，返回更新后对象） */
  setVisibility(id: string, visible: SkillVisibility): Promise<SkillApiDTO> {
    return http.patch<SkillApiDTO>(SKILL_PATHS.visibility(id), { visible }).then((r) => r.data);
  },
};

export { skillApi, SKILL_PATHS };
export type { SkillListParams };