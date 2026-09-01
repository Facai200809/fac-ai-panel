// input-configure-area.test.tsx
// InputConfigureArea 组件测试：模型控件接入注入的 /models 选项（ADR-011 §5）；
// agent 控件接入注入的已启用 /agent/list 选项（ADR-032），两者均为受控、空列表时不渲染。
// 桩 Configure.Select 渲染为可断言 DOM，验证字段、受控 value 与变更回调。
// eslint-disable @typescript-eslint/no-explicit-any -- Semi UI 桩组件 props 动态，测试桩无需精确类型
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('@douyinfe/semi-ui', () => {
  // 桩 Select.OptionGroup / Select.Option：渲染出可断言的 DOM 分组结构
  const OptionGroup = (props: any) => (
    <div data-testid="cfg-option-group" data-label={props.label}>
      {props.children}
    </div>
  );
  const Option = (props: any) => (
    <span data-testid="cfg-option" data-value={props.value}>
      {props.children ?? props.label}
    </span>
  );
  const ConfigureSelect = (props: any) => (
    <div
      data-testid="cfg-select"
      data-field={props.field}
      data-value={props.value ?? ''}
      data-has-onchange={props.onChange ? '1' : '0'}
    >
      {props.children}
    </div>
  );
  return {
    AIChatInput: {
      Configure: { Select: ConfigureSelect },
    },
    Select: { OptGroup: OptionGroup, Option },
  };
});

vi.mock('@douyinfe/semi-icons', () => ({
  IconFeishuLogo: () => null,
  IconGit: () => null,
  IconFigma: () => null,
}));

import InputConfigureArea from '@/components/f-ai-chat/input-configure-area';
import type { ModelSelectOption } from '@/schemas/model';
import type { AgentSelectOption } from '@/schemas/agent-management';

const MODEL_OPTIONS: ModelSelectOption[] = [
  { value: '1001', label: 'gpt-4o', group: 'OpenAI' },
  { value: '1002', label: 'claude-3.5', group: 'Anthropic' },
];

const AGENT_OPTIONS: AgentSelectOption[] = [
  { value: '2001', label: '客服助手', description: '处理客户咨询' },
  { value: '2002', label: '数据分析师', description: '数据洞察' },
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

  it('无任何选项时不渲染模型 / agent 控件', () => {
    render(<InputConfigureArea />);
    expect(screen.queryAllByTestId('cfg-select').length).toBe(0);
  });

  it('传入 modelOptions 时渲染模型控件，按 provider 分组显示（OptionGroup 标题=provider，Option 仅模型名）', () => {
    render(<InputConfigureArea modelOptions={MODEL_OPTIONS} />);
    const model = getSelectByField('model');
    expect(model).toBeTruthy();
    expect(getSelectByField('agent')).toBeUndefined();
    expect(screen.getByText('gpt-4o')).toBeTruthy();
    expect(screen.getByText('claude-3.5')).toBeTruthy();
    // 分组标题即 provider
    const groups = screen.getAllByTestId('cfg-option-group');
    expect(groups.map((g) => g.getAttribute('data-label'))).toEqual(['OpenAI', 'Anthropic']);
    // 组内 options 值对应 model_id
    const options = screen.getAllByTestId('cfg-option');
    expect(options.map((o) => o.getAttribute('data-value'))).toEqual(['1001', '1002']);
  });

  it('模型控件受控：value 透传选中 model_id，onChange 透传给变更函数', () => {
    const onChange = vi.fn();
    render(<InputConfigureArea modelOptions={MODEL_OPTIONS} value="1002" onChange={onChange} />);
    const model = getSelectByField('model')!;
    expect(model.getAttribute('data-value')).toBe('1002');
    expect(model.getAttribute('data-has-onchange')).toBe('1');
  });

  it('传入 agentOptions 时渲染 agent 控件并展示 agent 名', () => {
    render(<InputConfigureArea agentOptions={AGENT_OPTIONS} />);
    const agent = getSelectByField('agent');
    expect(agent).toBeTruthy();
    expect(getSelectByField('model')).toBeUndefined();
    expect(screen.getByText('客服助手')).toBeTruthy();
    expect(screen.getByText('数据分析师')).toBeTruthy();
    // 选项值即 agent_id
    const options = screen.getAllByTestId('cfg-option');
    expect(options.map((o) => o.getAttribute('data-value'))).toEqual(['2001', '2002']);
  });

  it('agent 控件受控：agentValue 透传选中 agent_id，onAgentChange 透传给变更函数', () => {
    const onAgentChange = vi.fn();
    render(<InputConfigureArea agentOptions={AGENT_OPTIONS} agentValue="2001" onAgentChange={onAgentChange} />);
    const agent = getSelectByField('agent')!;
    expect(agent.getAttribute('data-value')).toBe('2001');
    expect(agent.getAttribute('data-has-onchange')).toBe('1');
  });

  it('模型与 agent 选项同传时两个控件都渲染，field 互不冲突', () => {
    render(<InputConfigureArea modelOptions={MODEL_OPTIONS} agentOptions={AGENT_OPTIONS} />);
    expect(getSelectByField('model')).toBeTruthy();
    expect(getSelectByField('agent')).toBeTruthy();
  });
});