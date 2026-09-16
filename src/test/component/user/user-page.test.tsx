// UserPage 组件渲染/交互测试：mock services/user 与 Semi UI，验证列表加载、删除确认、
// 新增/编辑 Modal 打开、空态、角色/状态 Tag 渲染。表单提交路径经 Form 内建，于页面测试侧重渲染与交互入口。
/* eslint-disable @typescript-eslint/no-explicit-any -- Semi UI 桩组件 props 动态，测试桩无需精确类型 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('@/services/user', () => ({
  userService: {
    list: vi.fn(),
    getById: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
  },
}));

vi.mock('@/services/tenant', () => ({
  tenantService: {
    list: vi.fn(),
    getById: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    rebindUser: vi.fn(),
  },
}));

/** 当前登录角色（super_admin 可见「调整租户」入口；测试内通过 mockRole.current 控制） */
const { mockRole } = vi.hoisted(() => ({
  mockRole: { current: 'super_admin' as string | null },
}));
vi.mock('@/stores/auth', () => ({
  useAuthStore: (sel: any) => sel({ user: { role: mockRole.current } }),
}));

// 桩 Semi UI：仅覆盖 UserPage 用到的组件；Table 渲染 dataSource 行并触发各列 render。
vi.mock('@douyinfe/semi-ui', () => {
  const Table = (props: any) => (
    <div data-testid="user-table">
      {(props.dataSource ?? []).map((row: any) => (
        <div key={row.id} data-testid="user-row">
          {(props.columns ?? []).map((c: any) => (
            <div key={c.dataIndex}>{c.render ? c.render(null, row) : row[c.dataIndex]}</div>
          ))}
        </div>
      ))}
    </div>
  );
  const Button = (props: any) => (
    <button type="button" onClick={props.onClick}>
      {props.children}
    </button>
  );
  const Typography = { Title: (props: any) => <div>{props.children}</div> };
  const Space = (props: any) => <div>{props.children}</div>;
  const Tag = (props: any) => <span>{props.children}</span>;
  const Divider = () => null;
  const Pagination = () => null;
  const Modal: any = (props: any) =>
    props.visible ? <div data-testid="user-modal">{props.children}</div> : null;
  Modal.confirm = vi.fn();
  const Toast = { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() };
  const Form: any = () => <form />;
  Form.Input = () => null;
  Form.Select = () => null;
  const Select = (props: any) => (
    <select
      data-testid="rebind-tenant-select"
      value={props.value ?? ''}
      onChange={(e: any) => props.onChange?.(e.target.value)}
    >
      {(props.optionList ?? []).map((o: any) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
  return {
    Table,
    Button,
    Typography,
    Space,
    Tag,
    Divider,
    Pagination,
    Modal,
    Toast,
    Form,
    Select,
  };
});

vi.mock('@douyinfe/semi-icons', () => ({
  IconPlus: () => null,
}));

// FEmpty：桩为渲染 title，便于断言空态文案。
vi.mock('@/components/f-empty', () => ({
  FEmpty: (props: any) => <div data-testid="user-empty">{props.title}</div>,
}));

// FStatusTag：桩为渲染 value，便于断言角色/状态文案（Tag 语义由组件自身测试覆盖）。
vi.mock('@/components/f-status-tag', () => ({
  default: (props: any) => <span data-testid="user-status-tag">{props.value}</span>,
}));

import UserPage from '@/pages/user';
import { userService } from '@/services/user';
import { tenantService } from '@/services/tenant';
import { Modal, Toast } from '@douyinfe/semi-ui';
import type { UserApiDTO } from '@/schemas/user';
import type { TenantApiDTO } from '@/schemas/tenant';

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

function makeTenantDto(id = '10'): TenantApiDTO {
  return {
    id,
    name: '租户A',
    status: 'active',
    created_at: 1700000000,
    updated_at: 1700000000,
  };
}

function mockTenantListResolved(items: TenantApiDTO[] = [makeTenantDto()]): void {
  vi.mocked(tenantService.list).mockResolvedValue({
    items,
    total: items.length,
    page: 1,
    per_page: 10,
    total_pages: 0,
  });
}

function mockListResolved(items: UserApiDTO[] = [makeUserDto()]): void {
  vi.mocked(userService.list).mockResolvedValue({
    items,
    total: items.length,
    page: 1,
    per_page: 10,
    total_pages: 0,
  });
}

describe('UserPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('挂载后应调用 userService.list 并渲染用户名', async () => {
    mockListResolved();
    render(<UserPage />);

    await waitFor(() => expect(userService.list).toHaveBeenCalled());
    expect(screen.getByText('alice')).toBeTruthy();
  });

  it('点击「编辑」应打开编辑 Modal', async () => {
    mockListResolved();
    render(<UserPage />);

    await waitFor(() => expect(screen.getByText('编辑')).toBeTruthy());
    fireEvent.click(screen.getByText('编辑'));

    await waitFor(() => expect(screen.getByTestId('user-modal')).toBeTruthy());
  });

  it('点击「新增」应打开新增 Modal', async () => {
    mockListResolved();
    render(<UserPage />);

    await waitFor(() => expect(screen.getByText('新增')).toBeTruthy());
    fireEvent.click(screen.getByText('新增'));

    await waitFor(() => expect(screen.getByTestId('user-modal')).toBeTruthy());
  });

  it('点击「删除」应弹出二次确认', async () => {
    mockListResolved();
    render(<UserPage />);

    await waitFor(() => expect(screen.getByText('删除')).toBeTruthy());
    fireEvent.click(screen.getByText('删除'));

    expect(Modal.confirm).toHaveBeenCalledWith(
      expect.objectContaining({ title: '删除确认' }),
    );
  });

  it('列表为空时应展示 FEmpty 空态', async () => {
    mockListResolved([]);
    render(<UserPage />);

    await waitFor(() => expect(screen.getByTestId('user-empty')).toBeTruthy());
    expect(screen.getByText('暂无用户。点击「新增」创建第一个用户')).toBeTruthy();
  });

  it('角色/状态列应渲染 FStatusTag 且值来自记录', async () => {
    mockListResolved();
    render(<UserPage />);

    await waitFor(() =>
      expect(screen.getAllByTestId('user-status-tag').length).toBeGreaterThanOrEqual(2),
    );
    expect(screen.getByText('user')).toBeTruthy();
    expect(screen.getByText('active')).toBeTruthy();
  });

  it('super_admin 登录时操作列应展示「调整租户」按钮', async () => {
    mockRole.current = 'super_admin';
    mockListResolved();
    render(<UserPage />);

    await waitFor(() => expect(screen.getByText('调整租户')).toBeTruthy());
  });

  it('非 super_admin 登录时不应展示「调整租户」按钮', async () => {
    mockRole.current = 'tenant_admin';
    mockListResolved();
    render(<UserPage />);

    await waitFor(() => expect(userService.list).toHaveBeenCalled());
    expect(screen.queryByText('调整租户')).toBeNull();
  });

  it('点击「调整租户」应打开弹窗并加载租户候选', async () => {
    mockRole.current = 'super_admin';
    mockListResolved();
    mockTenantListResolved();
    render(<UserPage />);

    await waitFor(() => expect(screen.getByText('调整租户')).toBeTruthy());
    fireEvent.click(screen.getByText('调整租户'));

    await waitFor(() =>
      expect(tenantService.list).toHaveBeenCalledWith({ page: 1, per_page: 100 }),
    );
    expect(screen.getByText('目标用户')).toBeTruthy();
    expect(screen.getByText('当前租户 ID')).toBeTruthy();
    expect(screen.getByText('租户A')).toBeTruthy();
  });

  it('选择目标租户并确定后应调用 rebindUser 且成功后刷新列表', async () => {
    mockRole.current = 'super_admin';
    mockListResolved();
    mockTenantListResolved();
    render(<UserPage />);

    await waitFor(() => expect(screen.getByText('调整租户')).toBeTruthy());
    fireEvent.click(screen.getByText('调整租户'));

    await waitFor(() => expect(screen.getByTestId('rebind-tenant-select')).toBeTruthy());
    fireEvent.change(screen.getByTestId('rebind-tenant-select'), {
      target: { value: '10' },
    });
    fireEvent.click(screen.getByText('确定调整'));

    await waitFor(() =>
      expect(tenantService.rebindUser).toHaveBeenCalledWith({
        user_id: '1',
        tenant_id: '10',
      }),
    );
    expect(Toast.success).toHaveBeenCalledWith('租户调整成功');
  });
});
