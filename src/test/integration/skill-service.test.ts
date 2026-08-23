// skillService 编排测试：mock apis/skill，验证透传且无状态（对齐 mcp-service.test.ts / auth-service.test.ts）。
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/apis/skill', () => ({
  skillApi: {
    list: vi.fn(),
    getById: vi.fn(),
    remove: vi.fn(),
  },
}));

import { skillService } from '@/services/skill';
import { skillApi } from '@/apis/skill';
import type { SkillApiDTO } from '@/schemas/skill';

/** 构造符合 SkillApiDTO schema 的测试夹具（snake_case 必填字段齐全） */
function makeSkillDto(id = '1'): SkillApiDTO {
  return {
    id,
    name: '内部知识库',
    description: null,
    source: 'file:///skills/kb',
    trust: 'trusted',
    enabled: true,
    version: '1.0.0',
    author: 'fac-ai',
    created_at: 1,
    updated_at: 1,
  };
}

describe('skillService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('list 应透传 skillApi.list 并返回分页结果', async () => {
    const res = { items: [makeSkillDto()], total: 1, page: 1, per_page: 10, total_pages: 1 };
    vi.mocked(skillApi.list).mockResolvedValue(res);

    await expect(skillService.list({ page: 1, per_page: 10 })).resolves.toEqual(res);
    expect(skillApi.list).toHaveBeenCalledWith({ page: 1, per_page: 10 });
  });

  it('getById 应透传 skillApi.getById(id)', async () => {
    vi.mocked(skillApi.getById).mockResolvedValue(makeSkillDto('7'));

    await skillService.getById('7');

    expect(skillApi.getById).toHaveBeenCalledWith('7');
  });

  it('remove 应透传 skillApi.remove(id)', async () => {
    vi.mocked(skillApi.remove).mockResolvedValue(makeSkillDto('9'));

    await skillService.remove('9');

    expect(skillApi.remove).toHaveBeenCalledWith('9');
  });
});