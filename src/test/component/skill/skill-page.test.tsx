// SkillPage 组件渲染/交互测试：mock services/skill 与 Semi UI，验证列表、详情、删除、空态、上传、启停、可见性。
/* eslint-disable @typescript-eslint/no-explicit-any -- Semi UI 桩组件 props 动态，测试桩无需精确类型 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';

vi.mock('@/services/skill', () => ({
  skillService: {
    list: vi.fn(),
    getById: vi.fn(),
    remove: vi.fn(),
    upload: vi.fn(),
    getImportStatus: vi.fn(),
    setEnabled: vi.fn(),
    setVisibility: vi.fn(),
  },
}));

// 上传弹窗选中的文件名（测试注入：'.zip' 结尾通过，否则验证 zip 格式预检）
let zipFileName = 'kb.zip';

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
  const Select = (props: any) => (
    <button
      data-testid="semi-select"
      onClick={() => props.onChange?.(props.value === 'private' ? 'tenant' : 'private')}
    >
      {String(props.value ?? '')}
    </button>
  );
  const Switch = (props: any) => (
    <input
      type="checkbox"
      data-testid="semi-switch"
      checked={props.checked}
      aria-label={props['aria-label']}
      onClick={() => props.onChange?.(!props.checked)}
    />
  );
  const Upload = (props: any) => (
    <div>
      {props.children}
      <button
        type="button"
        data-testid="upload-trigger"
        onClick={() =>
          props.onChange?.({ fileList: [{ fileInstance: new File([], zipFileName) }] })
        }
      >
        选文件
      </button>
    </div>
  );
  const Input = {
    TextArea: (props: any) => (
      <textarea
        data-testid="upload-desc"
        value={props.value ?? ''}
        onChange={(e) => props.onChange?.(e.target.value)}
      />
    ),
  };
  const TextArea = Input.TextArea;
  const Tag = (props: any) => <span>{props.children}</span>;
  const Descriptions = (props: any) => (
    <div>{(props.data ?? []).map((d: any) => <span key={d.key}>{String(d.value)}</span>)}</div>
  );
  const Pagination = () => null;
  const Modal: any = (props: any) =>
    props.visible ? (
      <div data-testid="skill-modal">
        {props.children}
        {props.footer}
      </div>
    ) : null;
  Modal.confirm = vi.fn();
  const Toast = { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() };
  return {
    Table,
    Button,
    Typography,
    Divider,
    Space,
    Select,
    Switch,
    Upload,
    Input,
    TextArea,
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
  IconUpload: () => null,
}));

// FEmpty：桩为渲染 title，便于断言空态文案。
vi.mock('@/components/f-empty', () => ({
  FEmpty: (props: any) => <div data-testid="skill-empty">{props.title}</div>,
}));

import SkillPage from '@/pages/skill';
import { skillService } from '@/services/skill';
import { Modal, Toast } from '@douyinfe/semi-ui';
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
    zipFileName = 'kb.zip';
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

    expect(Modal.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: '删除确认' }));
  });

  it('列表为空时应展示 FEmpty 空态', async () => {
    mockListResolved([]);
    render(<SkillPage />);

    await waitFor(() => expect(screen.getByTestId('skill-empty')).toBeTruthy());
    expect(screen.getByText('暂无 skill。技能由后端从文件系统导入')).toBeTruthy();
  });

  it('点击「上传技能」应弹出上传弹窗', async () => {
    mockListResolved();
    render(<SkillPage />);

    await waitFor(() => expect(screen.getByText('上传技能')).toBeTruthy());
    fireEvent.click(screen.getByText('上传技能'));

    expect(screen.getByText('选择 zip')).toBeTruthy();
  });

  it('上传 zip 受理后应轮询导入状态，completed 关闭弹窗并刷新列表', async () => {
    mockListResolved();
    vi.mocked(skillService.upload).mockResolvedValue({ job_id: '1', status: 'accepted' });
    vi.mocked(skillService.getImportStatus).mockResolvedValue({
      job_id: '1',
      status: 'completed',
      file_count: 3,
      skill_name: 'kb',
    });
    render(<SkillPage />);

    await waitFor(() => expect(screen.getByText('上传技能')).toBeTruthy());
    fireEvent.click(screen.getByText('上传技能'));
    fireEvent.click(screen.getByTestId('upload-trigger')); // 选中 kb.zip
    fireEvent.click(screen.getByText('上传'));

    await waitFor(() =>
      expect(skillService.upload).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'kb.zip' }),
        '',
      ),
    );
    await waitFor(() => expect(skillService.getImportStatus).toHaveBeenCalledWith('1'));
    await waitFor(() => expect(Toast.success).toHaveBeenCalledWith('技能「kb」导入成功'));
    expect(skillService.list).toHaveBeenCalled(); // 成功后刷新
  });

  it('选择非 .zip 文件时阻止提交并提示', async () => {
    mockListResolved();
    render(<SkillPage />);

    await waitFor(() => expect(screen.getByText('上传技能')).toBeTruthy());
    fireEvent.click(screen.getByText('上传技能'));
    zipFileName = 'kb.txt';
    fireEvent.click(screen.getByTestId('upload-trigger'));
    fireEvent.click(screen.getByText('上传'));

    expect(screen.getByText('仅支持 .zip 格式的技能包')).toBeTruthy();
    expect(skillService.upload).not.toHaveBeenCalled();
  });

  it('导入失败(failed)时在弹窗展示 error_message，不关闭弹窗', async () => {
    mockListResolved();
    vi.mocked(skillService.upload).mockResolvedValue({ job_id: '2', status: 'accepted' });
    vi.mocked(skillService.getImportStatus).mockResolvedValue({
      job_id: '2',
      status: 'failed',
      error_message: '缺少 SKILL.md',
    });
    render(<SkillPage />);

    await waitFor(() => expect(screen.getByText('上传技能')).toBeTruthy());
    fireEvent.click(screen.getByText('上传技能'));
    fireEvent.click(screen.getByTestId('upload-trigger'));
    fireEvent.click(screen.getByText('上传'));

    await waitFor(() => expect(screen.getByText('缺少 SKILL.md')).toBeTruthy());
    expect(skillService.getImportStatus).toHaveBeenCalledWith('2');
    expect(skillService.list).toHaveBeenCalledTimes(1); // 仍为挂载那次，失败未追加刷新
  });

  it('切换启停开关应先弹确认，确认后调用 skillService.setEnabled', async () => {
    mockListResolved();
    vi.mocked(skillService.setEnabled).mockResolvedValue({ ...makeSkillDto(), enabled: false });
    render(<SkillPage />);

    await waitFor(() => expect(screen.getByTestId('semi-switch')).toBeTruthy());
    fireEvent.click(screen.getByTestId('semi-switch')); // checked=true → 下一值 false（停用）

    expect(Modal.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: '停用确认' }));
    const onOk = (
      vi.mocked(Modal.confirm).mock.calls[0][0] as { onOk?: () => void }
    ).onOk;
    if (onOk) await onOk();

    expect(skillService.setEnabled).toHaveBeenCalledWith('1', false);
  });

  it('详情中切换可见性应调用 skillService.setVisibility 并刷新详情', async () => {
    mockListResolved();
    vi.mocked(skillService.getById).mockResolvedValue(makeSkillDto());
    vi.mocked(skillService.setVisibility).mockResolvedValue({
      ...makeSkillDto(),
      visibility: 'tenant',
    });
    render(<SkillPage />);

    await waitFor(() => expect(screen.getByText('查看详情')).toBeTruthy());
    fireEvent.click(screen.getByText('查看详情'));
    await waitFor(() => expect(screen.getByTestId('skill-modal')).toBeTruthy());

    fireEvent.click(within(screen.getByTestId('skill-modal')).getByTestId('semi-select')); // 详情可见性 Select（默认为 private）

    await waitFor(() => expect(skillService.setVisibility).toHaveBeenCalledWith('1', 'tenant'));
  });
});