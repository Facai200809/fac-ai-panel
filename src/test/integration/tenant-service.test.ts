// tenantService 编排测试：mock apis/tenant，验证透传且无状态（对齐 agent-service.test.ts）。
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/apis/tenant', () => ({
  tenantApi: {
    list: vi.fn(),
    getById: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    rebindUser: vi.fn(),
  },
}));

import { tenantService } from '@/services/tenant';
import { tenantApi } from '@/apis/tenant';
import type { TenantApiDTO } from '@/schemas/tenant';
import type { UserApiDTO } from '@/schemas/user';

/** 构造符合 TenantApiDTO schema 的测试夹具（snake_case 必填字段齐全） */
function makeTenantDto(id = '1'): TenantApiDTO {
  return {
    id,
    name: '居间云',
    status: 'active',
    created_at: 1700000000,
    updated_at: 1700000000,
  };
}

/** 构造符合 UserApiDTO schema 的测试夹具（rebind 返回用户） */
function makeUserDto(id = '1'): UserApiDTO {
  return {
    id,
    tenant_id: '10',
    username: 'alice',
    display_name: '爱丽丝',
    email: null,
    phone: null,
    group_id: null,
    role: 'user',
    status: 'active',
    created_at: 1700000000,
    updated_at: 1700000000,
  };
}

describe('tenantService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('list 应透传 tenantApi.list 并返回分页结果', async () => {
    const res = { items: [makeTenantDto()], total: 1, page: 1, per_page: 10, total_pages: 1 };
    vi.mocked(tenantApi.list).mockResolvedValue(res);

    await expect(tenantService.list({ page: 1, per_page: 10 })).resolves.toEqual(res);
    expect(tenantApi.list).toHaveBeenCalledWith({ page: 1, per_page: 10 });
  });

  it('getById 应透传 tenantApi.getById(id)', async () => {
    vi.mocked(tenantApi.getById).mockResolvedValue(makeTenantDto('7'));

    await tenantService.getById('7');

    expect(tenantApi.getById).toHaveBeenCalledWith('7');
  });

  it('create 应透传 tenantApi.create(payload)', async () => {
    const payload = { name: '新租户', status: 'active' };
    vi.mocked(tenantApi.create).mockResolvedValue(makeTenantDto());

    await tenantService.create(payload);

    expect(tenantApi.create).toHaveBeenCalledWith(payload);
  });

  it('update 应透传 tenantApi.update(id, payload)', async () => {
    const payload = { status: 'inactive' };
    vi.mocked(tenantApi.update).mockResolvedValue(makeTenantDto());

    await tenantService.update('3', payload);

    expect(tenantApi.update).toHaveBeenCalledWith('3', payload);
  });

  it('remove 应透传 tenantApi.remove(id)', async () => {
    vi.mocked(tenantApi.remove).mockResolvedValue(makeTenantDto('9'));

    await tenantService.remove('9');

    expect(tenantApi.remove).toHaveBeenCalledWith('9');
  });

  it('rebindUser 应透传 tenantApi.rebindUser(payload)', async () => {
    vi.mocked(tenantApi.rebindUser).mockResolvedValue(makeUserDto('1'));

    await tenantService.rebindUser({ user_id: '1', tenant_id: '10' });

    expect(tenantApi.rebindUser).toHaveBeenCalledWith({ user_id: '1', tenant_id: '10' });
  });
});
