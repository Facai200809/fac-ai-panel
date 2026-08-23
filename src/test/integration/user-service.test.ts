// userService 编排测试：mock apis/user，验证透传且无状态（对齐 agent-service.test.ts）。
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/apis/user', () => ({
  userApi: {
    list: vi.fn(),
    getById: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
  },
}));

import { userService } from '@/services/user';
import { userApi } from '@/apis/user';
import type { UserApiDTO } from '@/schemas/user';

/** 构造符合 UserApiDTO schema 的测试夹具（snake_case 必填字段齐全） */
function makeUserDto(id = '1'): UserApiDTO {
  return {
    id,
    tenant_id: '10',
    username: 'alice',
    display_name: '爱丽丝',
    email: 'alice@example.com',
    phone: null,
    group_id: null,
    role: 'user',
    status: 'active',
    created_at: 1700000000,
    updated_at: 1700000000,
  };
}

describe('userService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('list 应透传 userApi.list 并返回分页结果', async () => {
    const res = { items: [makeUserDto()], total: 1, page: 1, per_page: 10, total_pages: 1 };
    vi.mocked(userApi.list).mockResolvedValue(res);

    await expect(userService.list({ page: 1, per_page: 10 })).resolves.toEqual(res);
    expect(userApi.list).toHaveBeenCalledWith({ page: 1, per_page: 10 });
  });

  it('getById 应透传 userApi.getById(id)', async () => {
    vi.mocked(userApi.getById).mockResolvedValue(makeUserDto('7'));

    await userService.getById('7');

    expect(userApi.getById).toHaveBeenCalledWith('7');
  });

  it('create 应透传 userApi.create(payload)', async () => {
    const payload = {
      username: 'bob',
      password: 'secret',
      role: 'tenant_admin' as const,
      status: 'active',
    };
    vi.mocked(userApi.create).mockResolvedValue(makeUserDto());

    await userService.create(payload);

    expect(userApi.create).toHaveBeenCalledWith(payload);
  });

  it('update 应透传 userApi.update(id, payload)', async () => {
    const payload = { role: 'tenant_admin' as const };
    vi.mocked(userApi.update).mockResolvedValue(makeUserDto());

    await userService.update('3', payload);

    expect(userApi.update).toHaveBeenCalledWith('3', payload);
  });

  it('remove 应透传 userApi.remove(id)', async () => {
    vi.mocked(userApi.remove).mockResolvedValue(makeUserDto('9'));

    await userService.remove('9');

    expect(userApi.remove).toHaveBeenCalledWith('9');
  });
});
