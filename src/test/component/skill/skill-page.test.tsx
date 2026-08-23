// SkillPage 组件渲染/交互测试：mock services/skill 与 Semi UI，验证列表加载（网格卡片）、详情弹窗、删除确认、空态。
/* eslint-disable @typescript-eslint/no-explicit-any -- Semi UI 桩组件 props 动态，测试桩无需精确类型 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('@/services/skill', () => ({
  skillService: {
    list: vi.fn(),
    getById: vi.fn(),
    remove: vi.fn(),
  },
}));

// 桩 Semi UI：仅覆盖 SkillPage 用到的组件；Descriptions 渲染 data 值、Table 渲染 dataSource 行。
vi.mock('@douyinfe/semi-ui', () => {
  const Table = (props: any) => (
    <div data-testid="skill-table">
      {(props.dataSource ?? []).map((row: any) => (
        <div key={row.id} data-testid="skill-row">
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
    props.visible ? <div data-testid="skill-modal">{props.children}</div> : null;
  Modal.confirm = vi.fn();
  const Toast = { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() };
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
  };
});

vi.mock('@douyinfe/semi-icons', () => ({
  IconGridView: () => null,
  IconListView: () => null,
}));

// FEmpty：桩为渲染 title，便于断言空态文案。
vi.mock('@/components/f-empty', () => ({
  FEmpty: (props: any) => <div data-testid="skill-empty">{props.title}</div>,
}));

import SkillPage from '@/pages/skill';
import { skillService } from '@/services/skill';
import { Modal } from '@douyinfe/semi-ui';
import type { SkillApiDTO } from '@/schemas/skill';

function makeSkillDto(id = '1'): SkillApiDTO {
  return {
    id,
    name: '内部知识库',
    description: '检索企业知识',
    source: 'file:///skills/kb',
    trust: 'trusted',
    enabled: true,
    version: '1.0.0',
    author: 'fac-ai',
    created_at: 1,
    updated_at: 1,
  };
}

function mockListResolved(items: SkillApiDTO[] = [makeSkillDto()]): void {
  vi.mocked(skillService.list).mockResolvedValue({
    items,
    total: items.length,
    page: 1,
    per_page: 10,
    total_pages: 0,
  });
}

describe('SkillPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('挂载后应调用 skillService.list 并渲染网格卡片名称', async () => {
    mockListResolved();
    render(<SkillPage />);

    await waitFor(() => expect(skillService.list).toHaveBeenCalled());
    expect(screen.getByText('内部知识库')).toBeTruthy();
  });

  it('点击「查看详情」应打开详情 Modal', async () => {
    mockListResolved();
    vi.mocked(skillService.getById).mockResolvedValue(makeSkillDto());
    render(<SkillPage />);

    await waitFor(() => expect(screen.getByText('查看详情')).toBeTruthy());
    fireEvent.click(screen.getByText('查看详情'));

    await waitFor(() => expect(screen.getByTestId('skill-modal')).toBeTruthy());
    expect(skillService.getById).toHaveBeenCalledWith('1');
  });

  it('点击「删除」应弹出二次确认', async () => {
    mockListResolved();
    render(<SkillPage />);

    await waitFor(() => expect(screen.getByText('删除')).toBeTruthy());
    fireEvent.click(screen.getByText('删除'));

    expect(Modal.confirm).toHaveBeenCalledWith(
      expect.objectContaining({ title: '删除确认' }),
    );
  });

  it('列表为空时应展示 FEmpty 空态', async () => {
    mockListResolved([]);
    render(<SkillPage />);

    await waitFor(() => expect(screen.getByTestId('skill-empty')).toBeTruthy());
    expect(screen.getByText('暂无 skill。技能由后端从文件系统导入')).toBeTruthy();
  });
});