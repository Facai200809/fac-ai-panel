// Skill 接口路径声明：分页列表 / 查单条详情 / 删除 / 预览解析 / 创建 / 更新 / 启停 / 可见性。经 axios，后端裸返回。
// openapi：POST /skill/preview（zip 解析回填）、POST /skill/create（JSON 落库）、PUT /skill/{id}（元数据更新，缺省不更新）、
// {id}/enable|disable(启停)、{id}/visibility(可见性)。POST /skill/upload 已废弃，新增走「preview 回填 → create」。
// 决策依据：ADR-013、ADR-003。
import type {
  SkillApiDTO,
  SkillCreateRequest,
  SkillPreviewResponse,
  SkillUpdateRequest,
  SkillVisibility,
} from '@/schemas/skill';
import type { PaginatedResult } from '@/schemas/common';
import { http } from './base';

const SKILL_PATHS = {
  list: '/skill/list',
  one: (id: string) => `/skill/${id}`,
  preview: '/skill/preview',
  create: '/skill/create',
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
   * 预览解析技能 zip 包（openapi POST /skill/preview，multipart/form-data）：解压校验后将文件落盘到技能目录并回填表单。
   * 传 file（必填）+ update_skill_id（可选，编辑场景携带：目标目录已存在时作为覆盖信号，否则 422 冲突报错）。
   * 返回 SkillPreviewResponse（name/description/version/author/trust_level/visibility/allowed_tools/file_count/base_dir），
   * base_dir 需保存并在提交时带回 create/update 落库。
   * axios 对 FormData 自动设置 multipart/form-data 边界，不手动指定 Content-Type（否则丢 boundary）。
   */
  preview(file: File, opts?: { updateSkillId?: string }): Promise<SkillPreviewResponse> {
    const formData = new FormData();
    formData.append('file', file);
    if (opts?.updateSkillId) formData.append('update_skill_id', opts.updateSkillId);
    return http.post<SkillPreviewResponse>(SKILL_PATHS.preview, formData).then((r) => r.data);
  },

  /** 创建 skill（openapi POST /skill/create，JSON 直填；配合 preview 回填二次编辑后落库） */
  create(body: SkillCreateRequest): Promise<SkillApiDTO> {
    return http.post<SkillApiDTO>(SKILL_PATHS.create, body).then((r) => r.data);
  },

  /** 更新 skill 元数据（openapi PUT /skill/{id}；字段缺省则不更新，改 name 同步重命名目录） */
  update(id: string, body: SkillUpdateRequest): Promise<SkillApiDTO> {
    return http.put<SkillApiDTO>(SKILL_PATHS.one(id), body).then((r) => r.data);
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