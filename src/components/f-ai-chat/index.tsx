// index.tsx
// FAiChat 主组件——对外唯一入口。
// 组装 useAgUiChat hook + Semi AIChatDialogue/AIChatInput + 默认 renderers + props 透传，
// 输出一个配置即用的完整对话组件。
import React, { useMemo } from 'react';
import { AIChatDialogue, AIChatInput, Empty } from '@douyinfe/semi-ui';
import type { DialogueContentItemRendererMap } from '@douyinfe/semi-ui/lib/es/aiChatDialogue/interface';
import type { MessageContent } from '@douyinfe/semi-ui/lib/es/aiChatInput/interface';

import { useAgUiChat } from './use-ag-ui-chat';
import { DEFAULT_ROLE_CONFIG } from './types';
import type { FAiChatProps, AgUiRendererOverrides } from './types';

import ToolCallRenderer from './renderers/tool-call-renderer';
import ReasoningRenderer from './renderers/reasoning-renderer';
import StepRenderer from './renderers/step-renderer';

// ════════════════════════════════════════════
// 默认 renderers（简陋版，包装为 (props) => ReactNode）
// ════════════════════════════════════════════

const DEFAULT_RENDERERS: AgUiRendererOverrides = {
  toolCall: (props) => <ToolCallRenderer {...props} />,
  reasoning: (props) => <ReasoningRenderer {...props} />,
  step: (props) => <StepRenderer {...props} />,
};

// ════════════════════════════════════════════
// 内部辅助函数
// ════════════════════════════════════════════

/** 从 AIChatInput 的 onMessageSend 回调内容中提取纯文本 */
function extractTextFromContent(content: MessageContent): string {
  const items = content.inputContents ?? [];
  return items
    .map((item) => {
      if (typeof item.text === 'string') return item.text;
      if (typeof item.content === 'string') return item.content;
      return '';
    })
    .filter(Boolean)
    .join('\n');
}

/** 安全解析 JSON 字符串为对象（失败返回 undefined） */
function safeParseJson(input?: string): Record<string, unknown> | undefined {
  if (!input) return undefined;
  try {
    return JSON.parse(input) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

/** 从 Reasoning ContentItem 中拼接思考文本 */
function extractReasoningText(item: unknown): string {
  const reasoning = item as { content?: { text?: string }[] };
  if (Array.isArray(reasoning?.content)) {
    return reasoning.content.map((c) => c?.text ?? '').join('');
  }
  return '';
}

/** 将 mergedRenderers 适配为 Semi 的 DialogueContentItemRendererMap */
function buildContentItemRenderer(
  renderers: AgUiRendererOverrides,
): DialogueContentItemRendererMap {
  const map: DialogueContentItemRendererMap = {};
  if (renderers.toolCall) {
    map['custom_tool_call'] = (item) =>
      renderers.toolCall!({
        toolCallId: item?.call_id ?? '',
        toolCallName: item?.name ?? '',
        args: safeParseJson(item?.input),
        result: item?.result,
      });
  }
  if (renderers.reasoning) {
    map['reasoning'] = (item, message) =>
      renderers.reasoning!({
        content: extractReasoningText(item),
        isStreaming: message?.status === 'in_progress',
      });
  }
  return map;
}

// ════════════════════════════════════════════
// 主组件
// ════════════════════════════════════════════

const FAiChat: React.FC<FAiChatProps> = (props) => {
  const {
    agent,
    roleConfig = DEFAULT_ROLE_CONFIG,
    dialogueProps,
    inputProps,
    // 受控
    chats: controlledChats,
    onChatsChange,
    // 半受控
    initialMessages,
    // 转换与参数
    transformInput,
    runParameters,
    // 钩子
    onMessagesChange,
    onRunStateChange,
    onError,
    // 渲染
    renderers,
    emptyState,
    // 杂项
    placeholder,
    className,
    style,
  } = props;

  // ── hook：状态机 ──
  const { chats, steps, generating, sendMessage, stopGenerate } = useAgUiChat({
    agent,
    controlledChats,
    onChatsChange,
    initialMessages,
    transformInput,
    runParameters,
    onMessagesChange,
    onRunStateChange,
    onError,
  });

  // ── 合并 renderers（用户覆盖优先）──
  const mergedRenderers = useMemo(
    () => ({ ...DEFAULT_RENDERERS, ...renderers }),
    [renderers],
  );

  // ── AIChatDialogue 的 renderDialogueContentItem 映射 ──
  const dialogueContentItemRenderer = useMemo(
    () => buildContentItemRenderer(mergedRenderers),
    [mergedRenderers],
  );

  const hasChats = !!chats && chats.length > 0;

  // ── 组装 ──
  return (
    <div
      className={className}
      style={{ display: 'flex', flexDirection: 'column', height: '100%', ...style }}
    >
      {/* 对话区 */}
      <div style={{ flex: 1, overflow: 'hidden' }}>
        {hasChats ? (
          // 展开顺序：先 {...dialogueProps} 再写组件自管字段，保证自管字段优先（spec §Semi 原生 props 透传 MUST）
          <AIChatDialogue
            {...dialogueProps}
            chats={chats}
            roleConfig={roleConfig}
            onChatsChange={onChatsChange}
            renderDialogueContentItem={dialogueContentItemRenderer}
          />
        ) : (
          emptyState ?? <Empty description="开始对话" />
        )}
      </div>

      {/* 步骤区（STEP_* 事件驱动，简陋版横向排列） */}
      {steps.length > 0 && (
        <div style={{ display: 'flex', gap: 8, padding: '4px 12px', flexShrink: 0 }}>
          {steps.map((s, i) => (
            <React.Fragment key={`${s.stepName}-${i}`}>
              {mergedRenderers.step?.(s)}
            </React.Fragment>
          ))}
        </div>
      )}

      {/* 输入区 */}
      <div style={{ flexShrink: 0 }}>
        <AIChatInput
          generating={generating}
          placeholder={placeholder}
          onMessageSend={(content) => {
            const text = extractTextFromContent(content);
            if (text) {
              void sendMessage(text);
            }
          }}
          onStopGenerate={stopGenerate}
          {...inputProps}
        />
      </div>
    </div>
  );
};

export default FAiChat;

// 类型与常量也经入口导出（契约要求）
export type { FAiChatProps, AgUiRendererOverrides, AgUiChatRunState } from './types';
export { DEFAULT_ROLE_CONFIG } from './types';
