// providerService 编排测试：mock apis/provider，验证 CRUD 透传且无状态（对齐 mcp-service / skill-service 测试）。
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/apis/provider', () => ({
  providerApi: {
    list: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
  },
}));

import { providerService } from '@/services/provider';
import { providerApi } from '@/apis/provider';
import type { ProviderApiDTO } from '@/schemas/provider';

/** 构造符合 ProviderApiDTO schema 的测试夹具（snake_case 必填字段齐全） */
function makeProviderDto(id = '1'): ProviderApiDTO {
  return {
    id,
    name: 'OpenAI',
    provider: 'openai',
    base_url: 'https://api.openai.com/v1',
    created_at: 1,
    updated_at: 1,
  };
}

describe('providerService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('list 应透传 providerApi.list 并返回分页结果', async () => {
    const page = { items: [makeProviderDto()], total: 1, page: 1, per_page: 10, total_pages: 1 };
    vi.mocked(providerApi.list).mockResolvedValue(page);

    await expect(providerService.list({ page: 1, per_page: 10 })).resolves.toEqual(page);
    expect(providerApi.list).toHaveBeenCalledWith({ page: 1, per_page: 10 });
  });

  it('create 应透传 CreateProviderRequest（含 api_key 明文入参）', async () => {
    const dto = makeProviderDto('7');
    vi.mocked(providerApi.create).mockResolvedValue(dto);

    const payload = {
      name: 'DeepSeek',
      base_url: 'https://api.deepseek.com/v1',
      provider: 'deepseek',
      api_key: 'sk-xxx',
    };
    await expect(providerService.create(payload)).resolves.toEqual(dto);
    expect(providerApi.create).toHaveBeenCalledWith(payload);
  });

  it('update 应透传 UpdateProviderRequest（api_key 提供时重加密）', async () => {
    const dto = makeProviderDto('9');
    vi.mocked(providerApi.update).mockResolvedValue(dto);

    const payload = { name: 'OpenAI 2', api_key: 'sk-new' };
    await providerService.update('9', payload);

    expect(providerApi.update).toHaveBeenCalledWith('9', payload);
  });

  it('remove 应透传 providerApi.remove(id)', async () => {
    vi.mocked(providerApi.remove).mockResolvedValue(makeProviderDto('9'));

    await providerService.remove('9');

    expect(providerApi.remove).toHaveBeenCalledWith('9');
  });
});