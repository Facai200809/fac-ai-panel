// ToolCallRenderer 展示测试：状态标签（loading/成功/失败）+ 调用详情（入参 JSON / 结果原文）。
// 决策依据：ADR-016 决策 4（工具卡展示聚合后的 args 与 result，详情默认折叠）。
// mock Semi UI / 图标：Collapse 展开渲染 Panel 子节点，便于断言详情内容；Tag 暴露 color 供状态断言。
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';

vi.mock('@douyinfe/semi-ui', () => {
  const Collapse = (props: { children?: ReactNode }) => <div data-testid="collapse">{props.children}</div>;
  Collapse.Panel = (props: { children?: ReactNode; header?: ReactNode }) => (
    <div data-testid="collapse-panel">
      <div data-testid="collapse-header">{props.header}</div>
      {props.children}
    </div>
  );
  const Tag = (props: { color?: string; children?: ReactNode; suffixIcon?: ReactNode }) => (
    <span data-testid="tag" data-color={props.color}>
      {props.suffixIcon}
      {props.children}
    </span>
  );
  const Space = (props: { children?: ReactNode }) => <span>{props.children}</span>;
  const Typography = {
    Text: (props: { children?: ReactNode }) => <span>{props.children}</span>,
  };
  return { Collapse, Tag, Space, Typography };
});

vi.mock('@douyinfe/semi-icons', () => ({
  IconClose: () => <span data-testid="icon-close" />,
  IconSpin: () => <span data-testid="icon-spin" />,
  IconTick: () => <span data-testid="icon-tick" />,
  IconWrench: () => <span data-testid="icon-wrench" />,
}));

import ToolCallRenderer, { ToolCallStatus } from '@/components/f-ai-chat/renderers/tool-call-renderer';
import type { ToolCallMessage } from '@/schemas/chat';

/** 构造工具调用夹具（默认 loading：无 result） */
function makeToolCall(overrides: Partial<ToolCallMessage> = {}): ToolCallMessage {
  return { id: 't1', type: 'tool_call', name: 'search', ...overrides };
}

describe('ToolCallStatus', () => {
  it('无 result → loading（light-blue + spin 图标）', () => {
    const { container } = render(<ToolCallStatus toolCall={makeToolCall()} />);
    expect(screen.getByText('search')).toBeDefined();
    expect(screen.getByTestId('icon-spin')).toBeDefined();
    expect(container.querySelector('[data-testid="tag"]')?.getAttribute('data-color')).toBe('light-blue');
  });

  it('有 result 且 is_error 非真 → 成功（green + tick 图标）', () => {
    const { container } = render(<ToolCallStatus toolCall={makeToolCall({ result: 'ok' })} />);
    expect(screen.getByTestId('icon-tick')).toBeDefined();
    expect(container.querySelector('[data-testid="tag"]')?.getAttribute('data-color')).toBe('green');
  });

  it('有 result 且 is_error=true → 失败（red + close 图标）', () => {
    const { container } = render(<ToolCallStatus toolCall={makeToolCall({ result: 'boom', is_error: true })} />);
    expect(screen.getByTestId('icon-close')).toBeDefined();
    expect(container.querySelector('[data-testid="tag"]')?.getAttribute('data-color')).toBe('red');
  });
});

describe('ToolCallRenderer', () => {
  it('入参与结果同时展示：入参 JSON 美化，结果保持后端原文（不二次格式化）', () => {
    const args = { q: 'a', limit: 10 };
    const result = 'line1\nline2';
    const { container } = render(<ToolCallRenderer toolCall={makeToolCall({ args, result })} />);

    expect(screen.getByText('入参')).toBeDefined();
    expect(screen.getByText('结果')).toBeDefined();
    const pres = container.querySelectorAll('pre');
    expect(pres).toHaveLength(2);
    // 入参：JSON.stringify(args, null, 2)
    expect(pres[0].textContent).toBe(JSON.stringify(args, null, 2));
    // 结果：逐字保留（含换行）
    expect(pres[1].textContent).toBe(result);
  });

  it('仅有入参时只渲染入参块，不渲染结果块', () => {
    const { container } = render(<ToolCallRenderer toolCall={makeToolCall({ args: { q: 'a' } })} />);
    expect(screen.getByText('入参')).toBeDefined();
    expect(screen.queryByText('结果')).toBeNull();
    expect(container.querySelectorAll('pre')).toHaveLength(1);
  });

  it('仅有结果时只渲染结果块（如 START/END 未带 args 的工具）', () => {
    const { container } = render(<ToolCallRenderer toolCall={makeToolCall({ result: 'done' })} />);
    expect(screen.queryByText('入参')).toBeNull();
    expect(screen.getByText('结果')).toBeDefined();
    expect(container.querySelectorAll('pre')).toHaveLength(1);
  });

  it('既无入参也无结果时不渲染详情面板（流式中尚未收到 END 的极短窗口）', () => {
    const { container } = render(<ToolCallRenderer toolCall={makeToolCall()} />);
    expect(screen.queryByTestId('collapse')).toBeNull();
    // 状态标签仍在（loading）
    expect(screen.getByText('search')).toBeDefined();
    expect(container.querySelectorAll('pre')).toHaveLength(0);
  });

  it('args 为空对象 {} 视同无入参（不渲染空入参块）', () => {
    const { container } = render(<ToolCallRenderer toolCall={makeToolCall({ args: {}, result: 'r' })} />);
    expect(screen.queryByText('入参')).toBeNull();
    expect(container.querySelectorAll('pre')).toHaveLength(1);
  });

  it('result 为空字符串视同无结果（不渲染空结果块）', () => {
    const { container } = render(<ToolCallRenderer toolCall={makeToolCall({ args: { a: 1 }, result: '' })} />);
    expect(screen.queryByText('结果')).toBeNull();
    expect(container.querySelectorAll('pre')).toHaveLength(1);
  });
});
