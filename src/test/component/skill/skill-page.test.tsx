// SkillPage 组件渲染/交互测试：mock services/skill 与 Semi UI，验证列表、统一表单 create/update、preview 回填、启停、删除、空态。
/* eslint-disable @typescript-eslint/no-explicit-any -- Semi UI 桩组件 props 动态，测试桩无需精确类型 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('@/services/skill', () => ({
  skillService: {
    list: vi.fn(),
    getById: vi.fn(),
    remove: vi.fn(),
    preview: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    setEnabled: vi.fn(),
    setVisibility: vi.fn(),
  },
}));

// FSidesheetForm：捕获 onSubmit/initValues/hasDelete/onDelete，渲染 children；用可控 fakeFormApi 模拟 preview 回填后提交。
vi.mock('@/components/f-sidesheet-form', () => {
  const fakeFormApi = { values: {} as any, setValues: (v: any) => { fakeFormApi.values = { ...fakeFormApi.values, ...v }; } };
  return {
    FSidesheetForm: (props: any) => {
      const { sideSheetProps, formProps, onDelete, hasDelete, onFormApiReady } = props;
      // Form 挂载即暴露 formApi：以 initValues 回填 fakeFormApi，preview 经 setValues 覆盖，提交读当前值
      fakeFormApi.values = { ...fakeFormApi.values, ...(formProps?.initValues ?? {}) };
      if (onFormApiReady) onFormApiReady(fakeFormApi);
      return sideSheetProps.visible ? (
        <div data-testid="skill-sidesheet">
          <h3>{sideSheetProps.title}</h3>
          <div data-testid="skill-form" data-initvalues={JSON.stringify(formProps?.initValues ?? {})}>
            {formProps?.children}
          </div>
          <button
            type="button"
            data-testid="skill-submit"
            onClick={() => formProps?.onSubmit?.(fakeFormApi.values)}
          >
            提交
          </button>
          {hasDelete && (
            <button type="button" data-testid="skill-delete" onClick={onDelete}>
              删除
            </button>
          )}
        </div>
      ) : null;
    },
  };
});

// 桩 Semi UI：仅覆盖 SkillPage 用到的组件；Table 渲染 dataSource 行，Form.* 渲染标签+值，Switch 可点击。
vi.mock('@douyinfe/semi-ui', () => {
  const Table = (props: any) => (
    <div data-testid="skill-table">
      {(props.dataSource ?? []).map((row: any) => (
        <div key={row.id} data-testid="skill-row">
          <span>{row.name}</span>
          {(props.columns ?? [])
            .filter((c: any) => c.title === '操作')
            .map((c: any) => c.render(null, row))}
          {(props.columns ?? [])
            .filter((c: any) => c.title === '启用')
            .map((c: any) => c.render(null, row))}
        </div>
      ))}
    </div>
  );
  const Button = (props: any) => (
    <button type="button" onClick={props.onClick} disabled={props.disabled}>
      {props.children}
      {props.icon}
    </button>
  );
  const Typography = { Title: (props: any) => <div>{props.children}</div> };
  const Divider = () => null;
  const Space = (props: any) => <div>{props.children}</div>;
  const Select = (props: any) => <div data-testid="semi-select">{props.label}</div>;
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
          props.onChange?.({ fileList: [{ fileInstance: new File([], 'kb.zip') }] })
        }
      >
        选文件
      </button>
    </div>
  );
  const Form: any = {};
  Form.Input = (props: any) => (
    <div data-testid="form-input" data-field={props.field} data-label={props.label}>
      {props.label}: {String(props.initValue ?? props.value ?? '')}
    </div>
  );
  Form.TextArea = Form.Input;
  Form.TagInput = (props: any) => <div data-testid="form-taginput" data-field={props.field} />;
  Form.Select = Form.Input;
  Form.Switch = (props: any) => <div data-testid="form-switch" data-field={props.field} />;
  const Row = (props: any) => <div>{props.children}</div>;
  const Col = (props: any) => <div>{props.children}</div>;
  const Tag = (props: any) => <span>{props.children}</span>;
  const TagGroup = (props: any) => (
    <span data-testid="skill-taggroup">
      {(props.tagList ?? []).map((t: any) => String(t?.name ?? t)).join(' ')}
    </span>
  );
  const Descriptions = (props: any) => (
    <div>{(props.data ?? []).map((d: any) => <span key={d.key}>{String(d.value)}</span>)}</div>
  );
  const Pagination = () => null;
  const Modal: any = () => null;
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
    Form,
    Row,
    Col,
    Tag,
    TagGroup,
    Descriptions,
    Pagination,
    Modal,
    Toast,
  };
});

vi.mock('@douyinfe/semi-icons', () => ({
  IconGridView: () => null,
  IconListView: () => <span data-testid="btn-list" />,
  IconUpload: () => null,
}));

// FEmpty：桩为渲染 title，便于断言空态文案。
vi.mock('@/components/f-empty', () => ({
  FEmpty: (props: any) => <div data-testid="skill-empty">{props.title}</div>,
}));

// FCard：渲染 title + children，简化网格断言。
vi.mock('@/components/f-card', () => ({
  default: (props: any) => (
    <div>
      <div>{props.title}</div>
      <div>{props.headerExtraContent}</div>
      <div>{props.children}</div>
    </div>
  ),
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
    trust: 'low',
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

  it('列表为空时应展示 FEmpty 空态', async () => {
    mockListResolved([]);
    render(<SkillPage />);

    await waitFor(() => expect(screen.getByTestId('skill-empty')).toBeTruthy());
    expect(screen.getByText('暂无 skill。可点击右上角「上传技能」导入 zip 包')).toBeTruthy();
  });

  it('点击网格卡片应打开编辑 SideSheet 并回填 initValues', async () => {
    mockListResolved();
    render(<SkillPage />);

    await waitFor(() => expect(screen.getByText('内部知识库')).toBeTruthy());
    fireEvent.click(screen.getByText('内部知识库'));

    await waitFor(() => expect(screen.getByTestId('skill-sidesheet')).toBeTruthy());
    expect(screen.getByText('编辑 Skill · 内部知识库')).toBeTruthy();
    expect(screen.getByTestId('skill-form').getAttribute('data-initvalues')).toContain('内部知识库');
  });

  it('新建模式：选 zip → 解析回填(preview) → 提交调用 skillService.create', async () => {
    mockListResolved();
    vi.mocked(skillService.preview).mockResolvedValue({
      name: 'kb',
      description: '新建技能',
      version: '1.0.0',
      author: 'fac-ai',
      trust_level: 'medium',
      visibility: 'tenant',
      file_count: 5,
      allowed_tools: [],
      base_dir: '/srv/skills/kb',
    });
    vi.mocked(skillService.create).mockResolvedValue({ ...makeSkillDto('1'), name: 'kb' });
    render(<SkillPage />);

    await waitFor(() => expect(screen.getByText('上传技能')).toBeTruthy());
    fireEvent.click(screen.getByText('上传技能'));
    await waitFor(() => expect(screen.getByTestId('skill-sidesheet')).toBeTruthy());

    // 选 zip 并解析
    fireEvent.click(screen.getByTestId('upload-trigger'));
    const previewBtn = await screen.findByText('解析并回填表单');
    fireEvent.click(previewBtn);
    await waitFor(() => expect(skillService.preview).toHaveBeenCalled());
    await waitFor(() => expect(Toast.success).toHaveBeenCalledWith('解析成功，请确认并编辑元数据'));

    // preview 后 key 变化重挂载，重新查询最新 submit 并提交
    const submitBtn = await screen.findByTestId('skill-submit');
    fireEvent.click(submitBtn);

    await waitFor(() =>
      expect(skillService.create).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'kb', description: '新建技能' }),
      ),
    );
    await waitFor(() => expect(Toast.success).toHaveBeenCalledWith('技能「kb」创建成功'));
  });

  it('编辑模式：提交调用 skillService.update', async () => {
    mockListResolved();
    render(<SkillPage />);

    await waitFor(() => expect(screen.getByText('内部知识库')).toBeTruthy());
    fireEvent.click(screen.getByText('内部知识库'));
    await waitFor(() => expect(screen.getByTestId('skill-sidesheet')).toBeTruthy());

    fireEvent.click(screen.getByTestId('skill-submit'));

    await waitFor(() =>
      expect(skillService.update).toHaveBeenCalledWith(
        '1',
        expect.objectContaining({ name: '内部知识库' }),
      ),
    );
  });

  it('编辑模式下点击删除应弹出二次确认', async () => {
    mockListResolved();
    render(<SkillPage />);

    await waitFor(() => expect(screen.getByText('内部知识库')).toBeTruthy());
    fireEvent.click(screen.getByText('内部知识库'));
    await waitFor(() => expect(screen.getByTestId('skill-delete')).toBeTruthy());

    fireEvent.click(screen.getByTestId('skill-delete'));

    expect(Modal.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: '删除确认' }));
  });

  it('列表启停开关应先弹确认，确认后调用 skillService.setEnabled', async () => {
    mockListResolved();
    vi.mocked(skillService.setEnabled).mockResolvedValue({ ...makeSkillDto(), enabled: false });
    render(<SkillPage />);

    // 切到列表视图（启停开关仅在 Table 中渲染）
    await waitFor(() => expect(screen.getByTestId('btn-list')).toBeTruthy());
    fireEvent.click(screen.getByTestId('btn-list'));

    await waitFor(() => expect(screen.getByTestId('semi-switch')).toBeTruthy());
    fireEvent.click(screen.getByTestId('semi-switch')); // checked=true → 下一值 false（停用）

    expect(Modal.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: '停用确认' }));
    const onOk = (
      vi.mocked(Modal.confirm).mock.calls[0][0] as { onOk?: () => void }
    ).onOk;
    if (onOk) void onOk();

    await waitFor(() => expect(skillService.setEnabled).toHaveBeenCalledWith('1', false));
  });
});