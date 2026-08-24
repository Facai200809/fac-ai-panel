// input-configure-area.test.tsx
// InputConfigureArea 组件测试：验证四个选择控件（模型 / MCP / 技能 / Agent）按 field 组装占位选项。
// 桩 Configure.Select / Configure.Mcp 渲染为可断言 DOM，验证字段与占位数据。
/* eslint-disable @typescript-eslint/no-explicit-any -- Semi UI 桩组件 props 动态，测试桩无需精确类型 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('@douyinfe/semi-ui', () => {
  const ConfigureSelect = (props: any) => (
    <div data-testid="cfg-select" data-field={props.field} data-init={props.initValue ?? ''}>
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

describe('InputConfigureArea', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('应渲染模型/MCP/技能/Agent 四个选择控件', () => {
    render(<InputConfigureArea />);
    expect(screen.getAllByTestId('cfg-select').length).toBe(3);
    expect(screen.getByTestId('cfg-mcp')).toBeTruthy();
  });

  it('Select 控件 field 应分别为 model / skill / agent', () => {
    render(<InputConfigureArea />);
    const fields = screen
      .getAllByTestId('cfg-select')
      .map((el) => el.getAttribute('data-field'));
    expect(fields).toEqual(expect.arrayContaining(['model', 'skill', 'agent']));
  });

  it('模型控件应带默认值 initValue', () => {
    render(<InputConfigureArea />);
    const model = screen
      .getAllByTestId('cfg-select')
      .find((el) => el.getAttribute('data-field') === 'model');
    expect(model?.getAttribute('data-init')).toBe('gpt-4o');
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
