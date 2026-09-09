// McpPage 组件渲染/交互测试：mock services/mcp 与 Semi UI，验证列表加载、新增弹窗、删除确认。
/* eslint-disable @typescript-eslint/no-explicit-any -- Semi UI 桩组件 props 动态，测试桩无需精确类型 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('@/services/mcp', () => ({
  mcpService: {
    create: vi.fn(),
    list: vi.fn(),
    getById: vi.fn(),
    remove: vi.fn(),
    enable: vi.fn(),
    disable: vi.fn(),
    inspect: vi.fn(),
  },
}));

// 桩 Semi UI：仅覆盖 McpPage 用到的组件，Table 渲染 dataSource 行供断言可见文本。
vi.mock('@douyinfe/semi-ui', () => {
  const Table = (props: any) => (
    <div data-testid="mcp-table">
      {(props.dataSource ?? []).map((row: any) => (
        <div key={row.id} data-testid="mcp-row">
          <span>{row.name}</span>
          {(props.columns ?? [])
            .filter((c: any) => c.title === '操作')
            .map((c: any) => c.render(null, row))}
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
  const Divider = () => null;
  const Space = (props: any) => <div>{props.children}</div>;
  const Select = () => null;
  const Tag = (props: any) => <span>{props.children}</span>;
  const Switch = (props: any) => (
    <input
      type="checkbox"
      data-testid="mcp-switcher"
      checked={props.checked}
      onChange={() => props.onChange?.(!props.checked)}
    />
  );
  const Pagination = () => null;
  const Modal: any = (props: any) =>
    props.visible ? <div data-testid="mcp-modal">{props.children}</div> : null;
  Modal.confirm = vi.fn();
  const Form: any = (props: any) => <form data-testid="mcp-form">{props.children}</form>;
  Form.Input = (props: any) => <input data-testid={`field-${props.field}`} />;
  const Toast = { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() };
  return {
    Table,
    Button,
    Typography,
    Divider,
    Space,
    Select,
    Tag,
    Switch,
    Pagination,
    Modal,
    Form,
    Toast,
  };
});

vi.mock('@douyinfe/semi-icons', () => ({
  IconGridView: () => null,
  IconListView: () => null,
  IconPlus: () => null,
}));

import McpPage from '@/pages/mcp';
import { mcpService } from '@/services/mcp';
import { Modal } from '@douyinfe/semi-ui';
import type { McpApiDTO } from '@/schemas/mcp';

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

function mockListResolved(): void {
  vi.mocked(mcpService.list).mockResolvedValue({
    items: [makeMcpDto()],
    total: 1,
    page: 1,
    per_page: 10,
    total_pages: 0,
  });
}

describe('McpPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('挂载后应调用 mcpService.list 并渲染列表项名称', async () => {
    mockListResolved();
    render(<McpPage />);

    await waitFor(() => expect(mcpService.list).toHaveBeenCalled());
    expect(screen.getByText('内部知识库')).toBeTruthy();
  });

  it('点击「新增」应打开新增弹窗并渲染名称输入项', async () => {
    mockListResolved();
    render(<McpPage />);

    fireEvent.click(screen.getByText('新增'));

    await waitFor(() => expect(screen.getByTestId('field-name')).toBeTruthy());
  });

  it('点击「删除」应弹出二次确认', async () => {
    mockListResolved();
    render(<McpPage />);

    await waitFor(() => expect(screen.getByText('删除')).toBeTruthy());
    fireEvent.click(screen.getByText('删除'));

    expect(Modal.confirm).toHaveBeenCalledWith(
      expect.objectContaining({ title: '删除确认' }),
    );
  });

  it('切换 Switcher 应触发 enable/disable（本次由 true 切到停用）', async () => {
    mockListResolved();
    vi.mocked(mcpService.disable).mockResolvedValue(makeMcpDto());
    render(<McpPage />);

    await waitFor(() => expect(screen.getByTestId('mcp-switcher')).toBeTruthy());
    fireEvent.click(screen.getByTestId('mcp-switcher'));

    await waitFor(() => expect(mcpService.disable).toHaveBeenCalledWith('1'));
  });

  it('点击「重新握手」应触发 inspect', async () => {
    mockListResolved();
    vi.mocked(mcpService.inspect).mockResolvedValue(makeMcpDto());
    render(<McpPage />);

    await waitFor(() => expect(screen.getByText('重新握手')).toBeTruthy());
    fireEvent.click(screen.getByText('重新握手'));

    await waitFor(() => expect(mcpService.inspect).toHaveBeenCalledWith('1'));
  });
});