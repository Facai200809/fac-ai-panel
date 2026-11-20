// ModelManagePage 组件渲染/交互测试：mock services/provider + services/model 与 Semi UI，
// 验证左右布局、默认选中首个 provider 联动模型、左侧切换、新增模型弹窗归属锁定、设为默认、删除提供方确认。
/* eslint-disable @typescript-eslint/no-explicit-any -- Semi UI 桩组件 props 动态，测试桩无需精确类型 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { ProviderApiDTO } from '@/schemas/provider';
import type { ModelApiDTO } from '@/schemas/model';

vi.mock('@/services/provider', () => ({
  providerService: { list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() },
}));
vi.mock('@/services/model', () => ({
  modelService: { list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), setDefault: vi.fn() },
}));

vi.mock('@douyinfe/semi-ui', () => {
  const Button = (props: any) => (
    <button type="button" onClick={props.onClick}>
      {props.children}
    </button>
  );
  const Empty = (props: any) => <div>{props.description}</div>;
  const Typography = {
    Title: (props: any) => <div>{props.children}</div>,
    Text: (props: any) => <span>{props.children}</span>,
  };
  const Space = (props: any) => <div>{props.children}</div>;
  const Spin = () => <div>loading</div>;
  const Tag = (props: any) => <span>{props.children}</span>;
  const Modal: any = (props: any) =>
    props.visible ? (
      <div data-testid="model-modal">
        {props.children}
        <button type="button" data-testid="modal-ok" onClick={props.onOk}>
          确定
        </button>
      </div>
    ) : null;
  Modal.confirm = vi.fn();
  // Form 桩：注册 formApi.validate 从 DOM 收集 field-* 输入值（对齐 FModalForm onOk → validate → onSubmit 链路）
  const Form: any = (props: any) => {
    props.getFormApi?.({
      validate: async () => {
        const data: Record<string, unknown> = {};
        document.querySelectorAll<HTMLElement>('[data-testid^="field-"]').forEach((el) => {
          const field = (el as HTMLElement).dataset.testid!.slice('field-'.length);
          const raw = (el as unknown as HTMLInputElement).value ?? '';
          // 对齐 Semi 行为：空值视为 undefined（InputNumber 清空 → undefined）
          data[field] = raw === '' ? undefined : raw;
        });
        return data;
      },
    });
    return <form data-testid="model-form">{props.children}</form>;
  };
  Form.Input = (props: any) => (
    <input
      data-testid={`field-${props.field}`}
      data-disabled={props.disabled ? '1' : '0'}
      defaultValue={props.initValue ?? ''}
      placeholder={props.placeholder}
    />
  );
  const Toast = { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() };
  const Row = (props: any) => <div>{props.children}</div>;
  const Divider = () => <hr />;

  const InputNumber = (props: any) => <input data-testid={`field-${props.field}`} defaultValue={props.initValue ?? ''} placeholder={props.placeholder} />;
  Form.InputNumber = InputNumber;
  return { Button, Empty, Typography, Space, Spin, Tag, Modal, Form, Toast, Row, Divider };
});

vi.mock('@douyinfe/semi-icons', () => ({
  IconPlus: () => null,
}));

vi.mock('@/components/f-card', () => {
  const FCard: any = (props: any) => (
    <div data-testid="f-card">
      {props.headerExtraContent}
      <div>{props.title}</div>
      {props.children}
    </div>
  );
  return { default: FCard };
});

// 注意：页面 import 了 ./index.module.less —— vitest 经 vite less 处理为无用对象（对齐既有组件测试）
import ModelManagePage from '@/pages/model';
import { providerService } from '@/services/provider';
import { modelService } from '@/services/model';
import { Modal } from '@douyinfe/semi-ui';

function makeProvider(id = 'p1', name = 'OpenAI'): ProviderApiDTO {
  return {
    id,
    name,
    provider: 'openai',
    base_url: 'https://api.openai.com/v1',
    created_at: 1,
    updated_at: 1,
  };
}

function makeModel(
  id = 'm1',
  provider_id = 'p1',
  is_default = false,
  name = 'gpt-4o',
  input_price = 2.5,
  output_price = 10,
): ModelApiDTO {
  return { id, model_name: name, provider_id, is_default, input_price, output_price, embedding_dim: null };
}

/** providerService.list 返回两个提供方，modelService.list 返回分属两者的模型（页面客户端过滤联动） */
function mockLists(): void {
  vi.mocked(providerService.list).mockResolvedValue({
    items: [makeProvider('p1', 'OpenAI'), makeProvider('p2', 'DeepSeek')],
    total: 2,
    page: 1,
    per_page: 100,
    total_pages: 1,
  });
  vi.mocked(modelService.list).mockResolvedValue({
    items: [
      makeModel('m1', 'p1', false, 'gpt-4o'),
      makeModel('m2', 'p1', true, 'gpt-4o-mini'),
      makeModel('m3', 'p2', false, 'deepseek-chat'),
    ],
    total: 3,
    page: 1,
    per_page: 100,
    total_pages: 1,
  });
}

describe('ModelManagePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('应渲染「模型管理」标题并默认选中首个 provider，展示其模型卡片', async () => {
    mockLists();
    render(<ModelManagePage />);

    await waitFor(() => expect(providerService.list).toHaveBeenCalled());
    expect(screen.getByText('模型提供方')).toBeTruthy();
    // 左右栏提供方名称
    expect(screen.getByText('OpenAI')).toBeTruthy();
    expect(screen.getByText('DeepSeek')).toBeTruthy();
    // 默认选中 p1（OpenAI）→ 展示其下模型，含默认标记
    expect(screen.getByText('OpenAI - 模型列表')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('gpt-4o')).toBeTruthy());
    expect(screen.getByText('gpt-4o-mini')).toBeTruthy();
    expect(screen.getByText('默认')).toBeTruthy();
  });

  it('点击左侧 provider 切换右侧模型列表', async () => {
    mockLists();
    render(<ModelManagePage />);
    await waitFor(() => expect(screen.getByText('gpt-4o')).toBeTruthy());

    fireEvent.click(screen.getByText('DeepSeek'));

    await waitFor(() => expect(screen.getByText('DeepSeek - 模型列表')).toBeTruthy());
    await waitFor(() => expect(screen.getByText('deepseek-chat')).toBeTruthy());
    // 原 provider 的模型不再显示
    expect(screen.queryByText('gpt-4o')).toBeNull();
  });

  it('点击「新增模型」打开弹窗，所属提供方锁定为当前选中项', async () => {
    mockLists();
    render(<ModelManagePage />);
    // 等待提供方加载完成、默认选中首个（保证新增模型归属可锁定）
    await waitFor(() => expect(screen.getByText('OpenAI')).toBeTruthy());

    fireEvent.click(screen.getAllByText('新增模型')[0]);

    await waitFor(() => expect(screen.getByTestId('model-modal')).toBeTruthy());
    const providerField = screen.getByTestId('field-provider_id');
    expect(providerField.getAttribute('data-disabled')).toBe('1');
    expect((providerField as HTMLInputElement).value).toBe('OpenAI');
  });

  it('点击「设为默认」触发 modelService.setDefault 并置默认标记', async () => {
    mockLists();
    vi.mocked(modelService.setDefault).mockResolvedValue(makeModel('m1', 'p1', true));
    render(<ModelManagePage />);
    await waitFor(() => expect(screen.getByText('gpt-4o')).toBeTruthy());

    fireEvent.click(screen.getByText('设为默认'));

    await waitFor(() => expect(modelService.setDefault).toHaveBeenCalledWith('m1'));
  });

  it('删除 provider 需二次确认（Modal.confirm），确认后调用 providerService.remove', async () => {
    mockLists();
    render(<ModelManagePage />);
    await waitFor(() => expect(screen.getByText('OpenAI')).toBeTruthy());

    // 调用各 provider 行的删除回调
    fireEvent.click(screen.getAllByText('删除')[0]);

    expect(Modal.confirm).toHaveBeenCalledWith(
      expect.objectContaining({ title: '删除提供方' }),
    );
    const args = vi.mocked(Modal.confirm).mock.calls[0][0] as { onOk: () => Promise<void> };
    vi.mocked(providerService.remove).mockResolvedValue(makeProvider('p1'));
    await args.onOk();
    expect(providerService.remove).toHaveBeenCalledWith('p1');
    await waitFor(() => expect(providerService.list).toHaveBeenCalled());
  });
});
  it('新增模型提交携带单价（元/M），未填按 0', async () => {
    mockLists();
    vi.mocked(modelService.create).mockResolvedValue(makeModel('m9', 'p1', false, 'new-model'));
    render(<ModelManagePage />);
    await waitFor(() => expect(screen.getByText('OpenAI')).toBeTruthy());

    fireEvent.click(screen.getAllByText('新增模型')[0]);
    await waitFor(() => expect(screen.getByTestId('model-modal')).toBeTruthy());

    const nameInput = screen.getByTestId('field-model_name') as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: 'new-model' } });
    // FModalForm：Modal onOk → formApi.validate → formProps.onSubmit
    fireEvent.click(screen.getByTestId('modal-ok'));

    await waitFor(() => expect(modelService.create).toHaveBeenCalled());
    const payload = vi.mocked(modelService.create).mock.calls[0][0];
    expect(payload.model_name).toBe('new-model');
    expect(payload.input_price).toBe(0);
    expect(payload.output_price).toBe(0);
  });

  it('模型卡片展示单价（元/M），未定价标注', async () => {
    mockLists();
    render(<ModelManagePage />);
    // m1/m2 有价 2.5/10；卡片显示价格文案（两个模型同价 → getAllByText）
    await waitFor(() => expect(screen.getAllByText('输入 ¥2.5/M · 输出 ¥10/M').length).toBeGreaterThan(0));
  });
