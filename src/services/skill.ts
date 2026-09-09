// Skill 业务编排：透传 apis/skill。service 不持有状态、不读写 localStorage（持久化归 store），
// 保持无状态 / 可单测（对齐 services/mcp.ts）。决策依据：ADR-013 §2、ADR-008 §2。
import type {
  SkillApiDTO,
  SkillCreateRequest,
  SkillPreviewResponse,
  SkillUpdateRequest,
  SkillVisibility,
} from '@/schemas/skill';
import type { PaginatedResult } from '@/schemas/common';
import { skillApi } from '@/apis/skill';
import type { SkillListParams } from '@/apis/skill';

const skillService = {
  /** 分页查询列表 */
  list(params?: SkillListParams): Promise<PaginatedResult<SkillApiDTO>> {
    return skillApi.list(params);
  },

  /** 查询单条详情 */
  getById(id: string): Promise<SkillApiDTO> {
    return skillApi.getById(id);
  },

  /** 删除 skill（软删 + 删文件目录） */
  remove(id: string): Promise<SkillApiDTO> {
    return skillApi.remove(id);
  },

  /** 预览解析技能 zip（openapi POST /skill/preview，落盘到技能目录，返回可回填字段 + base_dir；编辑场景传 updateSkillId 覆盖目录） */
  preview(file: File, opts?: { updateSkillId?: string }): Promise<SkillPreviewResponse> {
    return skillApi.preview(file, opts);
  },

  /** 创建 skill（openapi POST /skill/create，JSON 直填；配合 preview 回填二次编辑后落库） */
  create(body: SkillCreateRequest): Promise<SkillApiDTO> {
    return skillApi.create(body);
  },

  /** 更新 skill 元数据（openapi PUT /skill/{id}，字段缺省不更新） */
  update(id: string, body: SkillUpdateRequest): Promise<SkillApiDTO> {
    return skillApi.update(id, body);
  },

  /** 启用/停用技能（透传 enable|disable 二端点） */
  setEnabled(id: string, enabled: boolean): Promise<SkillApiDTO> {
    return skillApi.setEnabled(id, enabled);
  },

  /** 设置技能可见性（private | tenant | global） */
  setVisibility(id: string, visible: SkillVisibility): Promise<SkillApiDTO> {
    return skillApi.setVisibility(id, visible);
  },
};

export { skillService };