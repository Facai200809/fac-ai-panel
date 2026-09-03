// Skill 业务编排：透传 apis/skill。service 不持有状态、不读写 localStorage（持久化归 store），
// 保持无状态 / 可单测（对齐 services/mcp.ts）。决策依据：ADR-013 §2、ADR-008 §2。
import type {
  SkillApiDTO,
  SkillImportAcceptResponse,
  SkillImportStatusDto,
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

  /** 上传技能 zip 包并受理（multipart FormData；透传） */
  upload(file: File, description?: string): Promise<SkillImportAcceptResponse> {
    return skillApi.upload(file, description);
  },

  /** 查询技能导入任务状态（zip 异步轮询，透传） */
  getImportStatus(id: string): Promise<SkillImportStatusDto> {
    return skillApi.getImportStatus(id);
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