// input-configure-area.test.tsx
// InputConfigureArea 组件测试：验证模型控件接入注入的 /models 选项（ADR-011 §5），MCP / 技能 / Agent 保持占位。
// 桩 Configure.Select / Configure.Mcp 渲染为可断言 DOM，验证字段、受控 value 与变更回调。
// 测试约定：模型控件仅当 modelOptions 非空时渲染（空/null → 不出模型控件）；MCP / Skill / Agent 恒渲染占位。
/* eslint-disable @typescript-eslint/no-explicit-any -- Semi UI 桩组件 props 动态，测试桩无需精确类型 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('@douyinfe/semi-ui', () => {
  const ConfigureSelect = (props: any) => (
    <div
      data-testid="cfg-select"
      data-field={props.field}
      data-value={props.value ?? ''}
      data-has-onchange={props.onChange ? '1' : '0'}
    >
      {(props.optionList ?? []).map((o: any) => (
        <span key={o.value} data-testid="cfg-option">
          {o.label}
        </span>
      ))}
    </div>
  );
  const ConfigureMcp = (props: any) => (
    <div data-testid="cfg-mcp" data-count={props.options?.length ?? 0} />
  );
  return {
    AIChatInput: {
      Configure: { Select: ConfigureSelect, Mcp: ConfigureMcp },
    },
  };
});

vi.mock('@douyinfe/semi-icons', () => ({
  IconFeishuLogo: () => null,
  IconGit: () => null,
  IconFigma: () => null,
}));

import InputConfigureArea from '@/components/f-ai-chat/input-configure-area';

const MODEL_OPTIONS = [
  { value: '1001', label: 'gpt-4o (OpenAI)' },
  { value: '1002', label: 'claude-3.5 (Anthropic)' },
];

function getSelectByField(field: string) {
  return screen
    .getAllByTestId('cfg-select')
    .find((el) => el.getAttribute('data-field') === field);
}

describe('InputConfigureArea', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('无 modelOptions 时不渲染模型控件（仅 skill/agent 两个 Select），MCP 恒渲染', () => {
    render(<InputConfigureArea />);
    expect(screen.getAllByTestId('cfg-select').length).toBe(2);
    expect(getSelectByField('model')).toBeUndefined();
    expect(screen.getByTestId('cfg-mcp')).toBeTruthy();
  });

  it('传入 modelOptions 时渲染模型控件，且 optionList 来自注入（不再有 gpt-4o/claude-3.5 静态占位名冲突场景由注入决定）', () => {
    render(<InputConfigureArea modelOptions={MODEL_OPTIONS} />);
    const model = getSelectByField('model');
    expect(model).toBeTruthy();
    expect(screen.getByText('gpt-4o (OpenAI)')).toBeTruthy();
    expect(screen.getByText('claude-3.5 (Anthropic)')).toBeTruthy();
  });

  it('模型控件受控：value 透传选中 model_id，onChange 透传给变更函数', () => {
    const onChange = vi.fn();
    render(<InputConfigureArea modelOptions={MODEL_OPTIONS} value="1002" onChange={onChange} />);
    const model = getSelectByField('model')!;
    expect(model.getAttribute('data-value')).toBe('1002');
    expect(model.getAttribute('data-has-onchange')).toBe('1');
  });

  it('空数组等同缺省：不出模型控件', () => {
    render(<InputConfigureArea modelOptions={[]} />);
    expect(screen.getAllByTestId('cfg-select').length).toBe(2);
    expect(getSelectByField('model')).toBeUndefined();
  });

  it('MCP 控件应渲染 3 个占位选项', () => {
    render(<InputConfigureArea />);
    expect(screen.getByTestId('cfg-mcp').getAttribute('data-count')).toBe('3');
  });

  it('占位选项应包含中文文案（技能 / Agent）', () => {
    render(<InputConfigureArea />);
    expect(screen.getByText('代码评审技能')).toBeTruthy();
    expect(screen.getByText('基础助手')).toBeTruthy();
  });
});