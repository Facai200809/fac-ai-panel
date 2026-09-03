// AskUserCard 问答卡片组件测试（ADR-005 §5）。
// 验证：三类型（text / single_select / multi_select）× 两态（可交互 / disabled）+ 提交回调 payload 类型。
// 桩 Semi UI 组件避免 lottie/canvas 依赖，用原生 HTML 元素模拟交互。
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { ReactNode } from 'react';

// 桩 Semi UI：提供最小可交互实现
vi.mock('@douyinfe/semi-ui', () => {
  const TextArea = (props: {
    value?: string;
    onChange?: (val: string) => void;
    disabled?: boolean;
    placeholder?: string;
  }) => (
    <textarea
      data-testid="semi-textarea"
      value={props.value ?? ''}
      disabled={props.disabled}
      placeholder={props.placeholder}
      onChange={(e) => props.onChange?.(e.target.value)}
    />
  );
  const RadioGroup = (props: {
    value?: string;
    onChange?: (e: { target: { value: string } }) => void;
    disabled?: boolean;
    options?: { label: string; value: string }[];
  }) => (
    <div data-testid="semi-radio-group">
      {props.options?.map((opt) => (
        <button
          key={opt.value}
          data-testid={`radio-${opt.value}`}
          disabled={props.disabled}
          onClick={() => props.onChange?.({ target: { value: opt.value } })}
        >
          {opt.label}
        </button>
      ))}
      <span data-testid="radio-value">{props.value ?? ''}</span>
    </div>
  );
  const CheckboxGroup = (props: {
    value?: string[];
    onChange?: (val: string[]) => void;
    disabled?: boolean;
    options?: { label: string; value: string }[];
  }) => (
    <div data-testid="semi-checkbox-group">
      {props.options?.map((opt) => (
        <button
          key={opt.value}
          data-testid={`checkbox-${opt.value}`}
          disabled={props.disabled}
          onClick={() => {
            const current = props.value ?? [];
            const next = current.includes(opt.value)
              ? current.filter((v) => v !== opt.value)
              : [...current, opt.value];
            props.onChange?.(next);
          }}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
  const Button = (props: {
    children?: ReactNode;
    disabled?: boolean;
    onClick?: () => void;
    theme?: string;
  }) => (
    <button
      data-testid="semi-button"
      disabled={props.disabled}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
  const Tag = (props: { children?: ReactNode; color?: string; size?: string }) => (
    <span data-testid="semi-tag">{props.children}</span>
  );
  const Typography = {
    Text: (props: { children?: ReactNode; type?: string }) => (
      <span data-testid="semi-typography-text">{props.children}</span>
    ),
    Paragraph: (props: { children?: ReactNode }) => (
      <p data-testid="semi-typography-paragraph">{props.children}</p>
    ),
  };
  return { TextArea, RadioGroup, CheckboxGroup, Button, Tag, Typography };
});

import AskUserCard from '@/components/f-ai-chat/renderers/ask-user-card';
import type { AskUserCardProps } from '@/components/f-ai-chat/types';

/** 构造基础 props，允许覆盖 */
function baseProps(overrides?: Partial<AskUserCardProps>): AskUserCardProps {
  return {
    id: 'call_001',
    args: { question: '你叫什么？', type: 'text' },
    conversationStatus: 'active',
    onSubmit: vi.fn(),
    ...overrides,
  };
}

describe('AskUserCard', () => {
  it('无 result + 非 running → 可交互（渲染提交按钮）', () => {
    render(<AskUserCard {...baseProps()} />);
    expect(screen.getByText('你叫什么？')).toBeDefined();
    expect(screen.getByTestId('semi-textarea')).toBeDefined();
    expect(screen.getByText('提交')).toBeDefined();
  });

  it('有 result → disabled（无提交按钮，TextArea 展示 result）', () => {
    render(<AskUserCard {...baseProps({ result: '张三' })} />);
    expect(screen.queryByText('提交')).toBeNull();
    // result 回填到 TextArea 的 value
    const textarea = screen.getByTestId('semi-textarea') as HTMLTextAreaElement;
    expect(textarea.value).toBe('张三');
  });

  it('conversationStatus=waiting → 可交互（ask_user 等待作答恰是解锁时机）', () => {
    // waiting 是后端权威暂停态：正等用户回答，卡片表单/提交必须解锁，否则锁死无法提交。
    render(<AskUserCard {...baseProps({ conversationStatus: 'waiting' })} />);
    expect(screen.getByText('提交')).toBeDefined();
  });

  it('conversationStatus=running → disabled（即使无 result，agent 执行中后端会 422）', () => {
    render(<AskUserCard {...baseProps({ conversationStatus: 'running' })} />);
    expect(screen.queryByText('提交')).toBeNull();
    expect((screen.getByTestId('semi-textarea') as HTMLTextAreaElement).disabled).toBe(true);
  });

  it('提交时 → 乐观锁（点击提交后立即 disabled，无提交按钮，输入控件置灰）', () => {
    const onSubmit = vi.fn();
    render(<AskUserCard {...baseProps({ onSubmit })} />);
    fireEvent.change(screen.getByTestId('semi-textarea'), { target: { value: '李四' } });
    fireEvent.click(screen.getByText('提交'));
    expect(onSubmit).toHaveBeenCalledWith('李四');
    // 局部 submitting 置灰：提交按钮消失，输入控件 disabled
    expect(screen.queryByText('提交')).toBeNull();
    expect((screen.getByTestId('semi-textarea') as HTMLTextAreaElement).disabled).toBe(true);
  });

  it('提交后不清空输入（onSubmit 触发但 textarea 保留已填内容）', () => {
    const onSubmit = vi.fn();
    render(<AskUserCard {...baseProps({ onSubmit })} />);
    const textarea = screen.getByTestId('semi-textarea');
    fireEvent.change(textarea, { target: { value: '李四' } });
    fireEvent.click(screen.getByText('提交'));
    expect(onSubmit).toHaveBeenCalledWith('李四');
    const after = screen.getByTestId('semi-textarea') as HTMLTextAreaElement;
    expect(after.value).toBe('李四');
  });

  it('text 类型提交 → onSubmit 收到 string', () => {
    const onSubmit = vi.fn();
    render(<AskUserCard {...baseProps({ onSubmit })} />);
    const textarea = screen.getByTestId('semi-textarea');
    fireEvent.change(textarea, { target: { value: '李四' } });
    fireEvent.click(screen.getByText('提交'));
    expect(onSubmit).toHaveBeenCalledWith('李四');
  });

  it('single_select 类型提交 → onSubmit 收到 string', () => {
    const onSubmit = vi.fn();
    render(
      <AskUserCard
        {...baseProps({
          args: { question: '选哪个？', type: 'single_select', options: ['A', 'B'] },
          onSubmit,
        })}
      />,
    );
    fireEvent.click(screen.getByTestId('radio-A'));
    fireEvent.click(screen.getByText('提交'));
    expect(onSubmit).toHaveBeenCalledWith('A');
  });

  it('multi_select 类型提交 → onSubmit 收到 string[]', () => {
    const onSubmit = vi.fn();
    render(
      <AskUserCard
        {...baseProps({
          args: { question: '多选？', type: 'multi_select', options: ['X', 'Y', 'Z'] },
          onSubmit,
        })}
      />,
    );
    fireEvent.click(screen.getByTestId('checkbox-X'));
    fireEvent.click(screen.getByTestId('checkbox-Z'));
    fireEvent.click(screen.getByText('提交'));
    expect(onSubmit).toHaveBeenCalledWith(['X', 'Z']);
  });

  it('canSubmit=false 时提交按钮置灰（text 空输入）', () => {
    render(<AskUserCard {...baseProps()} />);
    const submitBtn = screen.getByText('提交').closest('button');
    expect(submitBtn).toBeDefined();
    expect(submitBtn!.disabled).toBe(true);
  });
});
