// f-ai-chat.test.tsx
// FAiChat 组件渲染测试：验证最小用法、空态、renderers 覆盖、dialogueProps/inputProps 透传。
// 用 vi.mock 桩 Semi UI 组件，捕获 props 传递。
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { ChatAgentSurface } from '@/schemas/agent';

// 桩 Semi UI：被测组件 + renderers 依赖的导出全部提供最小实现
vi.mock('@douyinfe/semi-ui', () => {
  // AIChatDialogue/AIChatInput/Empty 用 vi.fn 以便断言 props
  // props 类型需覆盖 FAiChat 实际传入的字段 + 可透传字段
  const AIChatDialogue = vi.fn(
    (props: {
      chats?: { length: number }[];
      roleConfig?: unknown;
      onChatsChange?: (chats: unknown) => void;
      align?: 'leftRight' | 'leftAlign';
      renderDialogueContentItem?: Record<string, (item: unknown) => ReactNode>;
    }) => (
      <div
        data-testid="ai-chat-dialogue"
        data-chats-count={props?.chats?.length ?? 0}
        data-align={props?.align ?? ''}
      />
    ),
  );
  const AIChatInput = vi.fn(
    (props: {
      generating?: boolean;
      placeholder?: string;
      round?: boolean;
      renderConfigureArea?: () => ReactNode;
      onMessageSend?: (content: { inputContents?: { type: string; text?: string }[] }) => void;
      onStopGenerate?: () => void;
    }) => (
      <div
        data-testid="ai-chat-input"
        data-generating={String(props?.generating ?? false)}
        data-round={String(props?.round ?? false)}
      />
    ),
  );
  const Empty = vi.fn((props: { description?: string }) => (
    <div data-testid="semi-empty">{props?.description ?? ''}</div>
  ));
  // renderers 依赖项提供最小桩（这些组件在本次测试中不会被实际渲染，仅保证模块可加载）
  const Tag = (props: { children?: ReactNode }) => <span>{props.children}</span>;
  const Typography = {
    Text: (props: { children?: ReactNode }) => <span>{props.children}</span>,
    Paragraph: (props: { children?: ReactNode }) => <p>{props.children}</p>,
    Title: (props: { children?: ReactNode }) => <h6>{props.children}</h6>,
  };
  const Space = (props: { children?: ReactNode }) => <div>{props.children}</div>;
  interface CollapseMock {
    (props: { children?: ReactNode }): ReactNode;
    Panel: (props: { children?: ReactNode }) => ReactNode;
  }
  const Collapse: CollapseMock = (props) => <div>{props.children}</div>;
  Collapse.Panel = (props) => <div>{props.children}</div>;
  const Spin = () => <span data-testid="semi-spin" />;
  const Divider = () => null;
  return { AIChatDialogue, AIChatInput, Empty, Tag, Typography, Collapse, Spin, Space, Divider };
});

import { AIChatDialogue, AIChatInput } from '@douyinfe/semi-ui';
import FAiChat from '@/components/f-ai-chat';
import type { FAiChatProps } from '@/components/f-ai-chat';

// f-empty 直接经子路径 @douyinfe/semi-ui/lib/es/empty 引入 Empty（绕开主包 mock），此处补充 mock
vi.mock('@douyinfe/semi-ui/lib/es/empty', () => ({
  default: (props: { title?: string; description?: ReactNode; children?: ReactNode }) => (
    <div data-testid="semi-empty">{props?.title ?? ''}</div>
  ),
}));

function createMockAgent(): ChatAgentSurface {
  return {
    threadId: 'test-thread',
    messages: [],
    isRunning: false,
    runAgent: vi.fn().mockResolvedValue({ thread: 'thread-1', accepted: true }),
    abortRun: vi.fn(),
    connect: vi.fn(),
    dispose: vi.fn(),
    attach: vi.fn(),
    addMessage: vi.fn(),
    setMessages: vi.fn(),
  } as unknown as ChatAgentSurface;
}

describe('FAiChat', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('最小用法：应渲染 AIChatInput，无消息时渲染 Empty 空态', () => {
    const agent = createMockAgent();
    const { getByTestId } = render(<FAiChat agent={agent} />);
    expect(getByTestId('ai-chat-input')).toBeTruthy();
    expect(getByTestId('semi-empty')).toBeTruthy();
  });

  it('有消息时应渲染 AIChatDialogue 且 chats 数量正确', () => {
    const agent = createMockAgent();
    const props: FAiChatProps = {
      agent,
      initialMessages: [{ id: 'm1', role: 'user', content: 'hello' }],
    };
    const { getByTestId } = render(<FAiChat {...props} />);
    const dialogue = getByTestId('ai-chat-dialogue');
    expect(dialogue).toBeTruthy();
    expect(dialogue.getAttribute('data-chats-count')).toBe('1');
  });

  it('自定义 emptyState 应替代默认 Empty', () => {
    const agent = createMockAgent();
    const { getByTestId, queryByTestId } = render(
      <FAiChat agent={agent} emptyState={<div data-testid="custom-empty">空</div>} />,
    );
    expect(getByTestId('custom-empty')).toBeTruthy();
    expect(queryByTestId('semi-empty')).toBeNull();
  });

  it('renderers.toolCall 覆盖应被组装进 AIChatDialogue 的渲染映射', () => {
    const agent = createMockAgent();
    const customToolCall = vi.fn(
      (props: { type: 'tool_call_group'; children: { id: string; name: string }[] }) => (
        <span data-testid="custom-tc">
          {props.children.map((c) => c.name).join(',')}
        </span>
      ),
    );
    render(
      <FAiChat
        agent={agent}
        initialMessages={[{ id: 'm1', role: 'user', content: 'hi' }]}
        renderers={{ toolCall: customToolCall }}
      />,
    );
    const callProps = vi.mocked(AIChatDialogue).mock.calls[0][0];
    // renderDialogueContentItem 在真实类型里是联合值，这里断言为可调用映射
    const map = callProps.renderDialogueContentItem as
      | Record<string, (item: unknown) => ReactNode>
      | undefined;
    expect(map).toBeDefined();
    const renderer = map?.['tool_call_group'];
    expect(typeof renderer).toBe('function');
    renderer!({ type: 'tool_call_group', children: [{ id: 'c1', type: 'tool_call', name: 'search' }] });
    expect(customToolCall).toHaveBeenCalled();
    const received = customToolCall.mock.calls[0][0];
    expect(received.children[0].id).toBe('c1');
    expect(received.children[0].name).toBe('search');
  });

  it('dialogueProps 应透传到 AIChatDialogue', () => {
    const agent = createMockAgent();
    render(
      <FAiChat
        agent={agent}
        initialMessages={[{ id: 'm1', role: 'user', content: 'hi' }]}
        dialogueProps={{ align: 'leftAlign' }}
      />,
    );
    const callProps = vi.mocked(AIChatDialogue).mock.calls[0][0];
    expect(callProps.align).toBe('leftAlign');
  });

  it('inputProps 应透传到 AIChatInput', () => {
    const agent = createMockAgent();
    // keepSkillAfterSend 在 Semi AIChatInputProps 中为必填，一并补齐
    render(<FAiChat agent={agent} inputProps={{ round: true, keepSkillAfterSend: false }} />);
    const callProps = vi.mocked(AIChatInput).mock.calls[0][0];
    expect(callProps.round).toBe(true);
  });

  it('AIChatInput 应内置 renderConfigureArea（输入框配置区占位入口）', () => {
    const agent = createMockAgent();
    render(<FAiChat agent={agent} />);
    const callProps = vi.mocked(AIChatInput).mock.calls[0][0];
    expect(typeof callProps.renderConfigureArea).toBe('function');
  });

  it('AIChatInput 的 onMessageSend 应触发 sendMessage 并调用 runAgent', async () => {
    const agent = createMockAgent();
    const { rerender } = render(<FAiChat agent={agent} />);
    // 取最新一次渲染的 AIChatInput props（rerender 确保拿到最新闭包）
    rerender(<FAiChat agent={agent} />);
    const callProps = vi.mocked(AIChatInput).mock.calls.at(-1)?.[0];
    expect(callProps?.onMessageSend).toBeDefined();
    // 模拟输入框提交：inputContents 含文本；onMessageSend 内部 void sendMessage(...)
    await act(async () => {
      callProps!.onMessageSend!({ inputContents: [{ type: 'text', text: '你好' }] });
    });
    expect(agent.runAgent).toHaveBeenCalled();
  });
});
