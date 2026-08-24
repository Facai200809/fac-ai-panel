// agentService 编排测试：mock apis/agent，验证透传且无状态（对齐 skill-service.test.ts / mcp-service.test.ts）。
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/apis/agent', () => ({
  agentApi: {
    list: vi.fn(),
    getById: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    bindMcp: vi.fn(),
    unbindMcp: vi.fn(),
    bindSkill: vi.fn(),
    unbindSkill: vi.fn(),
  },
}));

import { agentService } from '@/services/agent';
import { agentApi } from '@/apis/agent';
import type { AgentApiDTO, AgentDetail } from '@/schemas/agent-management';

/** 构造符合 AgentApiDTO schema 的测试夹具（snake_case 必填字段齐全） */
function makeAgentDto(id = '1'): AgentApiDTO {
  return {
    id,
    tenant_id: '0',
    owner_user_id: '0',
    name: '客服助手',
    description: '处理客户咨询',
    system_prompt: '你是一名客服助手',
    model: 'openai/gpt-4o',
    max_turns: 0,
    max_cost_usd: 0,
    enabled: true,
  };
}

/** 构造符合 AgentDetail schema 的测试夹具（含绑定集） */
function makeAgentDetail(id = '1'): AgentDetail {
  return {
    ...makeAgentDto(id),
    mcps: [],
    skills: [],
  };
}

describe('agentService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('list 应透传 agentApi.list 并返回分页结果', async () => {
    const res = { items: [makeAgentDto()], total: 1, page: 1, per_page: 10, total_pages: 1 };
    vi.mocked(agentApi.list).mockResolvedValue(res);

    await expect(agentService.list({ page: 1, per_page: 10 })).resolves.toEqual(res);
    expect(agentApi.list).toHaveBeenCalledWith({ page: 1, per_page: 10 });
  });

  it('getById 应透传 agentApi.getById(id)', async () => {
    vi.mocked(agentApi.getById).mockResolvedValue(makeAgentDetail('7'));

    await agentService.getById('7');

    expect(agentApi.getById).toHaveBeenCalledWith('7');
  });

  it('create 应透传 agentApi.create(payload)', async () => {
    const payload = {
      name: '新助手',
      description: 'desc',
      system_prompt: 'prompt',
      model: 'openai/gpt-4o',
    };
    vi.mocked(agentApi.create).mockResolvedValue(makeAgentDto());

    await agentService.create(payload);

    expect(agentApi.create).toHaveBeenCalledWith(payload);
  });

  it('update 应透传 agentApi.update(id, payload)', async () => {
    const payload = { enabled: false };
    vi.mocked(agentApi.update).mockResolvedValue(makeAgentDto());

    await agentService.update('3', payload);

    expect(agentApi.update).toHaveBeenCalledWith('3', payload);
  });

  it('remove 应透传 agentApi.remove(id)', async () => {
    vi.mocked(agentApi.remove).mockResolvedValue(makeAgentDto('9'));

    await agentService.remove('9');

    expect(agentApi.remove).toHaveBeenCalledWith('9');
  });

  it('bindMcp 应透传 agentApi.bindMcp(agentId, serverId)', async () => {
    vi.mocked(agentApi.bindMcp).mockResolvedValue(makeAgentDto('1'));

    await agentService.bindMcp('1', 'm1');

    expect(agentApi.bindMcp).toHaveBeenCalledWith('1', 'm1');
  });

  it('unbindMcp 应透传 agentApi.unbindMcp(agentId, serverId)', async () => {
    vi.mocked(agentApi.unbindMcp).mockResolvedValue(makeAgentDto('1'));

    await agentService.unbindMcp('1', 'm1');

    expect(agentApi.unbindMcp).toHaveBeenCalledWith('1', 'm1');
  });

  it('bindSkill 应透传 agentApi.bindSkill(agentId, skillId)', async () => {
    vi.mocked(agentApi.bindSkill).mockResolvedValue(makeAgentDto('1'));

    await agentService.bindSkill('1', 's1');

    expect(agentApi.bindSkill).toHaveBeenCalledWith('1', 's1');
  });

  it('unbindSkill 应透传 agentApi.unbindSkill(agentId, skillId)', async () => {
    vi.mocked(agentApi.unbindSkill).mockResolvedValue(makeAgentDto('1'));

    await agentService.unbindSkill('1', 's1');

    expect(agentApi.unbindSkill).toHaveBeenCalledWith('1', 's1');
  });
});