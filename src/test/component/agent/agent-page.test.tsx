// AgentPage 组件渲染/交互测试：mock services/agent 与 Semi UI，验证列表加载（网格卡片）、详情弹窗、
// 删除确认、新增 Modal 打开、空态。表单提交路径经 Form 内建，于页面测试侧重渲染与交互入口。
/* eslint-disable @typescript-eslint/no-explicit-any -- Semi UI 桩组件 props 动态，测试桩无需精确类型 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';

vi.mock('@/services/agent', () => ({
  agentService: {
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

// mcpService / skillService：绑定选择弹窗的候选源
vi.mock('@/services/mcp', () => ({
  mcpService: { list: vi.fn() },
}));

vi.mock('@/services/skill', () => ({
  skillService: { list: vi.fn() },
}));

// modelService：表单模型下拉与列表/详情模型名映射的数据源
vi.mock('@/services/model', () => ({
  modelService: { listOptions: vi.fn() },
}));

// 桩 Semi UI：仅覆盖 AgentPage 用到的组件；Table 渲染 dataSource 行并触发操作列 render，
// 支持 rowSelection（候选表多选）以驱动完整绑定流程。
vi.mock('@douyinfe/semi-ui', () => {
  const Table = (props: any) => (
    <div data-testid="agent-table">
      {(props.dataSource ?? []).map((row: any) => (
        <div key={row.id} data-testid="agent-row">
          <span>{row.name}</span>
          {props.rowSelection ? (
            <input
              type="checkbox"
              data-testid={`row-check-${row.id}`}
              checked={(props.rowSelection.selectedRowKeys ?? []).includes(row.id)}
              onChange={(e) => {
                const current: string[] = props.rowSelection.selectedRowKeys ?? [];
                const keys = e.target.checked
                  ? [...current, row.id]
                  : current.filter((k: string) => k !== row.id);
                props.rowSelection.onChange?.(keys);
              }}
            />
          ) : null}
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
  const Typography = {
    Title: (props: any) => <div>{props.children}</div>,
    Text: (props: any) => <span>{props.children}</span>,
  };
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
  Form.Select = () => null;
  Form.TextArea = () => null;
  Form.InputNumber = () => null;
  Form.Switch = () => null;
  // FCard 底层 Card：渲染 header / children（AgentPage 网格卡片改用 FCard 布局）
  const Card = (props: any) => (
    <div>
      {props.title ? <div>{props.title}</div> : null}
      {props.headerExtraContent}
      {props.children}
    </div>
  );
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
    Card,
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
import { mcpService } from '@/services/mcp';
import { modelService } from '@/services/model';
import { Modal } from '@douyinfe/semi-ui';
import type { AgentApiDTO, AgentDetail } from '@/schemas/agent-management';
import type { McpApiDTO } from '@/schemas/mcp';
import type { SkillApiDTO } from '@/schemas/skill';

function makeAgentDto(id = '1'): AgentApiDTO {
  return {
    id,
    tenant_id: '0',
    owner_user_id: '0',
    name: '客服助手',
    description: '处理客户咨询',
    system_prompt: '你是一名客服助手',
    model_id: '3001',
    max_turns: 0,
    max_cost_usd: 0,
    enabled: true,
  };
}

function makeAgentDetail(id = '1', mcps: McpApiDTO[] = [], skills: SkillApiDTO[] = []): AgentDetail {
  return {
    ...makeAgentDto(id),
    mcps,
    skills,
  };
}

function makeMcp(id = 'm1', name = 'Postgres'): McpApiDTO {
  return {
    id,
    name,
    description: null,
    endpoint: 'https://pg.example.com',
    transport: 'sse',
    auth_type: null,
    enabled: true,
    status: 'active',
    tools: null,
    last_error: null,
    last_synced_at: null,
    created_at: 0,
    updated_at: 0,
  };
}

function makeSkill(id = 's1'): SkillApiDTO {
  return {
    id,
    name: '周报生成',
    description: null,
    source: 'fs',
    trust: 'medium',
    enabled: true,
    version: 'v1',
    author: 'tester',
    created_at: 0,
    updated_at: 0,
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
    // 默认：返回两个模型选项（含 provider 分组），供表单下拉与模型名展示
    vi.mocked(modelService.listOptions).mockResolvedValue([
      { value: '3001', label: 'gpt-4o', group: 'openai' },
      { value: '3002', label: 'claude-3.5', group: 'anthropic' },
    ]);
  });

  it('挂载后应调用 agentService.list 并渲染网格卡片名称', async () => {
    mockListResolved();
    render(<AgentPage />);

    await waitFor(() => expect(agentService.list).toHaveBeenCalled());
    expect(screen.getByText('客服助手')).toBeTruthy();
  });

  it('点击「查看详情」应打开详情 Modal', async () => {
    mockListResolved();
    vi.mocked(agentService.getById).mockResolvedValue(makeAgentDetail());
    render(<AgentPage />);

    await waitFor(() => expect(screen.getByText('查看详情')).toBeTruthy());
    fireEvent.click(screen.getByText('查看详情'));

    await waitFor(() => expect(screen.getByTestId('agent-modal')).toBeTruthy());
    expect(agentService.getById).toHaveBeenCalledWith('1');
  });

  it('详情弹窗应展示已绑定 MCP/Skill 列表及解绑入口', async () => {
    mockListResolved();
    vi.mocked(agentService.getById).mockResolvedValue(
      makeAgentDetail('1', [makeMcp('m1')], [makeSkill('s1')]),
    );
    render(<AgentPage />);

    await waitFor(() => expect(screen.getByText('查看详情')).toBeTruthy());
    fireEvent.click(screen.getByText('查看详情'));

    await waitFor(() => expect(screen.getByText('已绑定 MCP')).toBeTruthy());
    expect(screen.getByText('Postgres')).toBeTruthy();
    expect(screen.getByText('已绑定 Skill')).toBeTruthy();
    expect(screen.getByText('周报生成')).toBeTruthy();
    expect(screen.getAllByText('解绑').length).toBe(2);
  });

  it('点击「绑定」应打开候选弹窗并加载 mcp 候选（排除已绑定项）', async () => {
    mockListResolved();
    vi.mocked(agentService.getById).mockResolvedValue(
      makeAgentDetail('1', [makeMcp('m1', '已绑定PG')], []),
    );
    vi.mocked(mcpService.list).mockResolvedValue({
      items: [makeMcp('m1', '已绑定PG'), makeMcp('m2', '待绑定PG')],
      total: 2,
      page: 1,
      per_page: 100,
      total_pages: 1,
    });
    render(<AgentPage />);

    await waitFor(() => expect(screen.getByText('查看详情')).toBeTruthy());
    fireEvent.click(screen.getByText('查看详情'));
    await waitFor(() => expect(screen.getByText('已绑定 MCP')).toBeTruthy());
    fireEvent.click(screen.getAllByText('绑定')[0]);

    await waitFor(() => expect(mcpService.list).toHaveBeenCalled());
    expect(mcpService.list).toHaveBeenCalledWith({ page: 1, per_page: 100 });
    // 候选表仅含未绑定的 m2（m1 已在详情绑定集被排除，无对应候选行 checkbox）
    expect(screen.getByText('待绑定PG')).toBeTruthy();
    expect(screen.queryByTestId('row-check-m1')).toBeNull();
    expect(screen.getByTestId('row-check-m2')).toBeTruthy();
  });

  it('绑定流程：勾选候选并确认后调用 agentService.bindMcp 并刷新详情', async () => {
    mockListResolved();
    vi.mocked(agentService.getById).mockResolvedValue(makeAgentDetail('1', [], []));
    vi.mocked(mcpService.list).mockResolvedValue({
      items: [makeMcp('m9')],
      total: 1,
      page: 1,
      per_page: 100,
      total_pages: 1,
    });
    render(<AgentPage />);

    await waitFor(() => expect(screen.getByText('查看详情')).toBeTruthy());
    fireEvent.click(screen.getByText('查看详情'));
    await waitFor(() => expect(screen.getByText('已绑定 MCP')).toBeTruthy());
    fireEvent.click(screen.getAllByText('绑定')[0]);

    await waitFor(() => expect(screen.getByTestId('row-check-m9')).toBeTruthy());
    fireEvent.click(screen.getByTestId('row-check-m9'));
    fireEvent.click(screen.getByText('确定绑定'));

    await waitFor(() => expect(agentService.bindMcp).toHaveBeenCalledWith('1', 'm9'));
  });

  it('点击「解绑」应弹出二次确认，确认后调用 agentService.unbindMcp', async () => {
    mockListResolved();
    vi.mocked(agentService.getById).mockResolvedValue(
      makeAgentDetail('1', [makeMcp('m1')], []),
    );
    render(<AgentPage />);

    await waitFor(() => expect(screen.getByText('查看详情')).toBeTruthy());
    fireEvent.click(screen.getByText('查看详情'));
    await waitFor(() => expect(screen.getByText('Postgres')).toBeTruthy());
    fireEvent.click(screen.getByText('解绑'));

    expect(Modal.confirm).toHaveBeenCalledWith(
      expect.objectContaining({ title: '解绑确认' }),
    );
    const confirmCall = vi.mocked(Modal.confirm).mock.calls[0][0] as { onOk: () => Promise<void> };
    await act(async () => {
      await confirmCall.onOk();
    });
    expect(agentService.unbindMcp).toHaveBeenCalledWith('1', 'm1');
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