// Skill 业务编排：透传 apis/skill。service 不持有状态、不读写 localStorage（持久化归 store），
// 保持无状态 / 可单测（对齐 services/mcp.ts）。决策依据：ADR-008 §2。
import type { SkillApiDTO } from '@/schemas/skill';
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
};

export { skillService };