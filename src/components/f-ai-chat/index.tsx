// index.tsx
// FAiChat 主组件——对外唯一入口。
// 组装 useAgUiChat hook + Semi AIChatDialogue/AIChatInput + 默认 renderers + props 透传，
// 输出一个配置即用的完整对话组件。
import React, { useMemo, useCallback } from 'react';
import { AIChatDialogue, AIChatInput, Empty } from '@douyinfe/semi-ui';
import type { DialogueContentItemRendererMap } from '@douyinfe/semi-ui/lib/es/aiChatDialogue/interface';
import type { MessageContent } from '@douyinfe/semi-ui/lib/es/aiChatInput/interface';

import { useAgUiChat } from './use-ag-ui-chat';
import { DEFAULT_ROLE_CONFIG } from './types';
import type { FAiChatProps, AgUiRendererOverrides, ArtifactRenderProps } from './types';
import type { ConversationStatus, ResumeEntry, AskUserArgs } from '@/schemas/chat';
import { useAuthStore } from '@/stores/auth';

import ToolCallRenderer from './renderers/tool-call-renderer';
import ReasoningRenderer from './renderers/reasoning-renderer';
import StepRenderer from './renderers/step-renderer';
import ArtifactRenderer from './renderers/artifact-renderer';
import AskUserCard from './renderers/ask-user-card';
import InputConfigureArea from './input-configure-area';

// ════════════════════════════════════════════
// 默认 renderers（简陋版，包装为 (props) => ReactNode）
// ════════════════════════════════════════════

const DEFAULT_RENDERERS: AgUiRendererOverrides = {
  toolCall: (props) => <ToolCallRenderer {...props} />,
  reasoning: (props) => <ReasoningRenderer {...props} />,
  artifact: (props) => <ArtifactRenderer {...props} />,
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

/** 从 Reasoning ContentItem 中拼接思考文本 */
function extractReasoningText(item: unknown): string[] {
  const reasoning = item as { content?: { text?: string }[] };
  if (Array.isArray(reasoning?.content)) {
    return reasoning.content.map((c) => c?.text ?? '');
  }
  return [];
}

/** 从 Reasoning ContentItem 中提取聚合轮数（缺省 1） */
function extractReasoningCount(item: unknown): number {
  const reasoning = item as { count?: number };
  return typeof reasoning?.count === 'number' && reasoning.count > 0 ? reasoning.count : 1;
}

/**
 * 构建 Semi ContentItem 渲染器 map。
 * 新增 ask_user 注册项——渲染 AskUserCard 并闭包注入 conversationStatus / onAskUserSubmit（ADR-005 §5）。
 */
function buildContentItemRenderer(
  renderers: AgUiRendererOverrides,
  conversationStatus: ConversationStatus,
  onAskUserSubmit: (interruptId: string, payload: string | string[]) => void,
): DialogueContentItemRendererMap {
  const map: DialogueContentItemRendererMap = {};
  if (renderers.toolCall) {
    map['tool_call_group'] = (item) => {
      const groupItem = item as { type: string; children: unknown[] };
      return renderers.toolCall!({
        type: 'tool_call_group',
        children: (groupItem.children ?? []) as never,
      });
    };
  }
  if (renderers.reasoning) {
    map['reasoning'] = (item, message) =>
      renderers.reasoning!({
        contents: extractReasoningText(item),
        isStreaming: message?.status === 'in_progress',
        count: extractReasoningCount(item),
      });
  }
  // ── artifact → ArtifactRenderer（产物文件展示，同 batch 聚合为 artifacts 列表）──
  if (renderers.artifact) {
    map['artifact'] = (item) => {
      const artifact = item as { type?: string; artifacts?: unknown };
      const artifacts = (Array.isArray(artifact.artifacts) ? artifact.artifacts : []).filter(
        (a): a is { path: string; suffix?: string; size?: string } => {
          if (typeof a !== 'object' || a === null) return false;
          const p = (a as { path?: unknown }).path;
          return typeof p === 'string';
        },
      );
      return renderers.artifact!({ artifacts });
    };
  }
  // ── ask_user → AskUserCard（ADR-005 §5）──
  map['ask_user'] = (item) => {
    const askItem = item as {
      id?: string;
      call_id?: string;
      args?: AskUserArgs;
      result?: string;
    };
    const itemId = askItem.id ?? askItem.call_id ?? '';
    return (
      <AskUserCard
        id={itemId}
        args={askItem.args ?? { question: '' }}
        result={askItem.result}
        conversationStatus={conversationStatus}
        onSubmit={(payload) => onAskUserSubmit(itemId, payload)}
      />
    );
  };
  return map;
}

// ════════════════════════════════════════════
// 主组件
// ════════════════════════════════════════════

const FAiChat: React.FC<FAiChatProps> = (props) => {
  const {
    agent,
    roleConfig: roleConfigProp,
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
    // 终态历史刷新
    onRunFinished,
    onRunStarted,
    syncedMessages,
    // 渲染
    renderers,
    emptyState,
    onArtifactClick,
    // 杂项
    placeholder,
    className,
    style,
    // 中断交互
    conversationStatus = 'active',
    // 模型选择（ADR-011 §5，pages 注入 /models 列表）
    modelOptions,
    selectedModelId,
    onModelSelect,
    // agent 选择（ADR-032，pages 注入 /agent/list 已启用列表）
    agentOptions,
    selectedAgentId,
    onAgentSelect,
  } = props;

  // ── 默认角色配置：user 角色名取当前登录用户的登录名（未登录回退 '我'），自定义 roleConfig 时优先 ──
  const currentUser = useAuthStore((s) => s.user);
  const roleConfig = useMemo(
    () => roleConfigProp ?? { ...DEFAULT_ROLE_CONFIG, user: { name: currentUser?.display_name ?? '我' } },
    [roleConfigProp, currentUser],
  );

  // ── hook：状态机 ──
  const { chats, generating, runState, sendMessage, stopGenerate, resumeRun } = useAgUiChat({
    agent,
    controlledChats,
    onChatsChange,
    initialMessages,
    transformInput,
    runParameters,
    conversationStatus,
    onMessagesChange,
    onRunStateChange,
    onError,
    onRunFinished,
    onRunStarted,
    syncedMessages,
  });

  // ── ask_user 提交 → 构造 ResumeEntry → resumeRun（ADR-005 §2）──
  const handleAskUserSubmit = useCallback(
    (interruptId: string, payload: string | string[]) => {
      const entry: ResumeEntry = {
        interruptId,
        status: 'resolved',
        payload,
      };
      void resumeRun([entry]);
    },
    [resumeRun],
  );

  // ── 合并 renderers（用户覆盖优先）──
  // 默认 artifact renderer 按实例闭包注入 onArtifactClick（ADR-012 决策 3 数据链路）；
  // 用户自定义 artifact renderer 由 ...renderers 后置展开覆盖，仍优先。
  const mergedRenderers = useMemo(
    () => ({
      ...DEFAULT_RENDERERS,
      artifact:
        renderers?.artifact ??
        ((props: ArtifactRenderProps) => (
          <ArtifactRenderer {...props} onArtifactClick={onArtifactClick} />
        )),
      ...renderers,
    }),
    [renderers, onArtifactClick],
  );

  // ── AIChatDialogue 的 renderDialogueContentItem 映射 ──
  // 闭包注入 conversationStatus（AskUserCard 表单/提交锁以原始 status 为权威）+ handleAskUserSubmit，状态切换时 map 重建
  const dialogueContentItemRenderer = useMemo(
    () => buildContentItemRenderer(mergedRenderers, conversationStatus, handleAskUserSubmit),
    [mergedRenderers, conversationStatus, handleAskUserSubmit],
  );

  // ── 输入框锁定：waiting 态也禁用（ADR-005 §3）──
  const inputLocked = generating || runState === 'waiting';

  const hasChats = !!chats && chats.length > 0;

  // ── 组装 ──
  return (
    <div
      className={className}
      style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 16, ...style }}
    >
      {/* 对话区 */}
      <div style={{ flex: 1, overflow: 'hidden' }}>
        {hasChats ? (
          // 展开顺序：先 {...dialogueProps} 再写组件自管字段，保证自管字段优先（spec §Semi 原生 props 透传 MUST）
          <AIChatDialogue
            {...dialogueProps}
            // style={{
            //   backgroundColor: 'var(--semi-color-fill-0)',
            //   borderRadius: 12,
            //   boxShadow: 'var(--inset-shadow)',
            //   padding: 8,
            // }}
            chats={chats}
            roleConfig={roleConfig}
            onChatsChange={onChatsChange}
            renderDialogueContentItem={dialogueContentItemRenderer}
          />
        ) : (
          // 空态由调用方经 emptyState 注入；未注入时保留中性 Semi Empty（组件层不耦合任何具体页面/业务空态）
          emptyState ?? <Empty description="暂无会话" />
        )}
      </div>

      {/* 步骤区（STEP_* 事件驱动，简陋版横向排列） */}
      {/* 暂时不做展示，因为后端暂时还没有 STEP_* 事件 */}
      {/* {steps.length > 0 && (
        <div style={{ display: 'flex', gap: 8, padding: '4px 12px', flexShrink: 0 }}>
          {steps.map((s, i) => (
            <React.Fragment key={`${s.stepName}-${i}`}>
              {mergedRenderers.step?.(s)}
            </React.Fragment>
          ))}
        </div>
      )} */}

      {/* 输入区（generating 时显示 loading 卡片替代输入框） */}
      <AIChatInput
        style={{ minHeight: '200px', height: '15vh', border: 'none', borderRadius: 12 }}
        className="f-card-box"
        generating={inputLocked}
        placeholder={placeholder}
        round={false}
        renderConfigureArea={() => (
          <InputConfigureArea
            modelOptions={modelOptions}
            value={selectedModelId}
            onChange={onModelSelect}
            agentOptions={agentOptions}
            agentValue={selectedAgentId}
            onAgentChange={onAgentSelect}
          />
        )}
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
  );
};

export default FAiChat;

// 类型与常量也经入口导出（契约要求）
export type { FAiChatProps, AgUiRendererOverrides, AgUiChatRunState } from './types';
export { DEFAULT_ROLE_CONFIG } from './types';
