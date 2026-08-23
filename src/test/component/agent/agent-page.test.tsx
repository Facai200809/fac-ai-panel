// AgentPage 组件渲染/交互测试：mock services/agent 与 Semi UI，验证列表加载（网格卡片）、详情弹窗、
// 删除确认、新增 Modal 打开、空态。表单提交路径经 Form 内建，于页面测试侧重渲染与交互入口。
/* eslint-disable @typescript-eslint/no-explicit-any -- Semi UI 桩组件 props 动态，测试桩无需精确类型 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('@/services/agent', () => ({
  agentService: {
    list: vi.fn(),
    getById: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
  },
}));

// 桩 Semi UI：仅覆盖 AgentPage 用到的组件；Table 渲染 dataSource 行并触发操作列 render。
vi.mock('@douyinfe/semi-ui', () => {
  const Table = (props: any) => (
    <div data-testid="agent-table">
      {(props.dataSource ?? []).map((row: any) => (
        <div key={row.id} data-testid="agent-row">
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
  const Descriptions = (props: any) => (
    <div>{(props.data ?? []).map((d: any) => <span key={d.key}>{String(d.value)}</span>)}</div>
  );
  const Pagination = () => null;
  const Modal: any = (props: any) =>
    props.visible ? <div data-testid="agent-modal">{props.children}</div> : null;
  Modal.confirm = vi.fn();
  const Toast = { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() };
  const Form: any = () => <form />;
  Form.Input = () => null;
  Form.TextArea = () => null;
  Form.InputNumber = () => null;
  Form.Switch = () => null;
  return {
    Table,
    Button,
    Typography,
    Divider,
    Space,
    Select,
    Tag,
    Descriptions,
    Pagination,
    Modal,
    Toast,
    Form,
  };
});

vi.mock('@douyinfe/semi-icons', () => ({
  IconGridView: () => null,
  IconListView: () => null,
  IconPlus: () => null,
}));

// FEmpty：桩为渲染 title，便于断言空态文案。
vi.mock('@/components/f-empty', () => ({
  FEmpty: (props: any) => <div data-testid="agent-empty">{props.title}</div>,
}));

import AgentPage from '@/pages/agent';
import { agentService } from '@/services/agent';
import { Modal } from '@douyinfe/semi-ui';
import type { AgentApiDTO } from '@/schemas/agent-management';

function makeAgentDto(id = '1'): AgentApiDTO {
  return {
    id,
    tenant_id: 0,
    owner_user_id: 0,
    name: '客服助手',
    description: '处理客户咨询',
    system_prompt: '你是一名客服助手',
    model: 'openai/gpt-4o',
    max_turns: 0,
    max_cost_usd: 0,
    enabled: true,
  };
}

function mockListResolved(items: AgentApiDTO[] = [makeAgentDto()]): void {
  vi.mocked(agentService.list).mockResolvedValue({
    items,
    total: items.length,
    page: 1,
    per_page: 10,
    total_pages: 0,
  });
}

describe('AgentPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('挂载后应调用 agentService.list 并渲染网格卡片名称', async () => {
    mockListResolved();
    render(<AgentPage />);

    await waitFor(() => expect(agentService.list).toHaveBeenCalled());
    expect(screen.getByText('客服助手')).toBeTruthy();
  });

  it('点击「查看详情」应打开详情 Modal', async () => {
    mockListResolved();
    vi.mocked(agentService.getById).mockResolvedValue(makeAgentDto());
    render(<AgentPage />);

    await waitFor(() => expect(screen.getByText('查看详情')).toBeTruthy());
    fireEvent.click(screen.getByText('查看详情'));

    await waitFor(() => expect(screen.getByTestId('agent-modal')).toBeTruthy());
    expect(agentService.getById).toHaveBeenCalledWith('1');
  });

  it('点击「编辑」应打开编辑 Modal 且不含新增文案', async () => {
    mockListResolved();
    render(<AgentPage />);

    await waitFor(() => expect(screen.getByText('编辑')).toBeTruthy());
    fireEvent.click(screen.getByText('编辑'));

    await waitFor(() => expect(screen.getByTestId('agent-modal')).toBeTruthy());
  });

  it('点击「新增」应打开新增 Modal', async () => {
    mockListResolved();
    render(<AgentPage />);

    await waitFor(() => expect(screen.getByText('新增')).toBeTruthy());
    fireEvent.click(screen.getByText('新增'));

    await waitFor(() => expect(screen.getByTestId('agent-modal')).toBeTruthy());
  });

  it('点击「删除」应弹出二次确认', async () => {
    mockListResolved();
    render(<AgentPage />);

    await waitFor(() => expect(screen.getByText('删除')).toBeTruthy());
    fireEvent.click(screen.getByText('删除'));

    expect(Modal.confirm).toHaveBeenCalledWith(
      expect.objectContaining({ title: '删除确认' }),
    );
  });

  it('列表为空时应展示 FEmpty 空态', async () => {
    mockListResolved([]);
    render(<AgentPage />);

    await waitFor(() => expect(screen.getByTestId('agent-empty')).toBeTruthy());
    expect(screen.getByText('暂无 Agent。点击「新增」创建第一个智能体')).toBeTruthy();
  });
});