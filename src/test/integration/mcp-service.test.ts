// mcpService 编排测试：mock apis/mcp，验证透传且无状态（对齐 auth-service.test.ts）。
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/apis/mcp', () => ({
  mcpApi: {
    create: vi.fn(),
    list: vi.fn(),
    getById: vi.fn(),
    remove: vi.fn(),
    enable: vi.fn(),
    disable: vi.fn(),
    inspect: vi.fn(),
  },
}));

import { mcpService } from '@/services/mcp';
import { mcpApi } from '@/apis/mcp';
import type { McpApiDTO } from '@/schemas/mcp';

/** 构造符合 McpApiDTO schema 的测试夹具（snake_case 必填字段齐全） */
function makeMcpDto(id = '1'): McpApiDTO {
  return {
    id,
    name: '内部知识库',
    description: null,
    endpoint: 'http://127.0.0.1:9000',
    transport: 'http',
    auth_type: null,
    enabled: true,
    status: 'active',
    tools: null,
    last_error: null,
    last_synced_at: null,
    created_at: 1,
    updated_at: 1,
  };
}

describe('mcpService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('list 应透传 mcpApi.list 并返回分页结果', async () => {
    const res = { items: [makeMcpDto()], total: 1, page: 1, per_page: 10, total_pages: 1 };
    vi.mocked(mcpApi.list).mockResolvedValue(res);

    await expect(mcpService.list({ page: 1, per_page: 10 })).resolves.toEqual(res);
    expect(mcpApi.list).toHaveBeenCalledWith({ page: 1, per_page: 10 });
  });

  it('create 应透传 mcpApi.create', async () => {
    vi.mocked(mcpApi.create).mockResolvedValue(makeMcpDto());
    const body = { name: 'n', endpoint: 'e', auth_secret: 'sk' };

    await mcpService.create(body);

    expect(mcpApi.create).toHaveBeenCalledWith(body);
  });

  it('remove 应透传 mcpApi.remove(id)', async () => {
    vi.mocked(mcpApi.remove).mockResolvedValue(makeMcpDto('9'));

    await mcpService.remove('9');

    expect(mcpApi.remove).toHaveBeenCalledWith('9');
  });

  it('enable 应透传 mcpApi.enable(id)', async () => {
    vi.mocked(mcpApi.enable).mockResolvedValue(makeMcpDto('2'));

    await mcpService.enable('2');

    expect(mcpApi.enable).toHaveBeenCalledWith('2');
  });

  it('disable 应透传 mcpApi.disable(id)', async () => {
    vi.mocked(mcpApi.disable).mockResolvedValue(makeMcpDto('3'));

    await mcpService.disable('3');

    expect(mcpApi.disable).toHaveBeenCalledWith('3');
  });

  it('inspect 应透传 mcpApi.inspect(id)', async () => {
    vi.mocked(mcpApi.inspect).mockResolvedValue(makeMcpDto('4'));

    await mcpService.inspect('4');

    expect(mcpApi.inspect).toHaveBeenCalledWith('4');
  });
});