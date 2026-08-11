# 步骤 05：index.tsx — FAiChat 主组件组装

> 文件：`src/components/f-ai-chat/index.tsx`
> 依赖：[步骤 01](./01-types.md)、[02](./02-ag-ui-adapter.md)、[03](./03-renderers.md)、[04](./04-use-ag-ui-chat.md)（全部前置步骤）

---

## 目标

实现 `FAiChat` 主组件——对外唯一入口。组装 `useAgUiChat` hook + Semi `AIChatDialogue` / `AIChatInput` + 默认 renderers + props 透传，输出一个配置即用的完整对话组件。

---

## 模块结构

```
src/components/f-ai-chat/
└── index.tsx    ← 本步骤唯一文件
```

---

## 核心定义

```tsx
// index.tsx
import React, { useMemo } from 'react';
import { AIChatDialogue, AIChatInput, Empty, Spin } from '@douyinfe/semi-ui';

import { useAgUiChat } from './use-ag-ui-chat';
import { DEFAULT_ROLE_CONFIG } from './types';
import type { FAiChatProps, AgUiRendererOverrides } from './types';

import ToolCallRenderer from './renderers/tool-call-renderer';
import ReasoningRenderer from './renderers/reasoning-renderer';
import StepRenderer from './renderers/step-renderer';

// ════════════════════════════════════════════
// 默认 renderers（简陋版）
// ════════════════════════════════════════════

const DEFAULT_RENDERERS: AgUiRendererOverrides = {
  toolCall: (props) => <ToolCallRenderer {...props} />,
  reasoning: (props) => <ReasoningRenderer {...props} />,
  step: (props) => <StepRenderer {...props} />,
};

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
    loadingState,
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
  const dialogueContentItemRenderer = useMemo(() => {
    // 将 mergedRenderers 适配为 Semi 的 DialogueContentItemRendererMap
    // key 对应 ContentItem 的 type 字段：
    //   'custom_tool_call' → mergedRenderers.toolCall
    //   'reasoning'        → mergedRenderers.reasoning
    // 实现占位
  }, [mergedRenderers]);

  // ── 组装 ──
  return (
    <div className={className} style={{ display: 'flex', flexDirection: 'column', height: '100%', ...style }}>
      {/* 对话区 */}
      <div style={{ flex: 1, overflow: 'hidden' }}>
        {chats && chats.length > 0 ? (
          <AIChatDialogue
            chats={chats}
            roleConfig={roleConfig}
            onChatsChange={onChatsChange}
            renderDialogueContentItem={dialogueContentItemRenderer}
            {...dialogueProps}
          />
        ) : (
          emptyState ?? <Empty description="开始对话" />
        )}
      </div>

      {/* 步骤区（STEP_* 事件驱动，简陋版横向排列） */}
      {steps.length > 0 && (
        <div style={{ display: 'flex', gap: 8, padding: '4px 12px', flexShrink: 0 }}>
          {steps.map((s, i) => (
            <React.Fragment key={i}>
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
            // 从 AIChatInput 的 onMessageSendProps 提取文本
            // 实现占位：const text = extractText(content); sendMessage(text)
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
```

---

## 调用关系

```
pages/chat/index.tsx（调用方）
  │
  │  <FAiChat
  │    agent={agent}
  │    roleConfig={…}           // 可选，默认 DEFAULT_ROLE_CONFIG
  │    dialogueProps={{ mode: 'leftAlign' }}
  │    onMessagesChange={…}
  │  />
  │
  └─ FAiChat 内部：
       useAgUiChat(agent, …)
         → { chats, generating, sendMessage, stopGenerate }
       AIChatDialogue(chats, roleConfig, renderDialogueContentItem, …dialogueProps)
       AIChatInput(generating, onMessageSend→sendMessage, onStopGenerate→stopGenerate, …inputProps)
       renderers: DEFAULT_RENDERERS ⊕ props.renderers
```

---

## 设计要点

1. **`export default FAiChat` + `export type { … }`**：组件默认导出，类型与 `DEFAULT_ROLE_CONFIG` 命名导出。这样 `import FAiChat, { DEFAULT_ROLE_CONFIG } from '@/components/f-ai-chat'` 即可。契约要求入口暴露 `FAiChat`/`FAiChatProps`/`AgUiRendererOverrides`/`AgUiChatRunState`/`DEFAULT_ROLE_CONFIG`。

2. **renderers 合并策略**：`{ ...DEFAULT_RENDERERS, ...renderers }`——用户传入的覆盖项优先，未覆盖的用简陋默认。用 `useMemo` 缓存避免重渲染。这样 pages 只需覆盖想定制的 renderer（如只换 toolCall），其余用默认。

3. **`renderDialogueContentItem` 适配**：Semi `AIChatDialogue` 的 `renderDialogueContentItem` 是一个 `DialogueContentItemRendererMap`（按 ContentItem type 分发）。index.tsx 需把 `mergedRenderers` 的函数适配为这个 map 的格式，key 用 `'custom_tool_call'` / `'reasoning'` 等（与 adapter 生成的 `type` 字段对齐）。具体 key 需在实现时查阅 Semi `DialogueContentItemRendererMap` 类型确认。

4. **`onMessageSend` 提取文本**：Semi `AIChatInput` 的 `onMessageSend` 回调参数是 `OnMessageSendProps`（含 `inputContents` / `references` / `attachments` / `setup`）。v1 先提取 `inputContents` 中的文本部分传给 `sendMessage(text)`，附件/引用后续迭代再处理。提取逻辑封装为内部辅助函数 `extractTextFromContent`。

5. **布局用 flex 纵向**：对话区 `flex: 1` + `overflow: hidden`（由 Semi 内部滚动），输入区 `flexShrink: 0`。`FAiChat` 自身填满父容器（`height: 100%`），由 pages 的 `FCard` 控制外框尺寸。不写 `.less`，内联 style + Semi token 即可（v1 简陋）。

6. **`dialogueProps` / `inputProps` 展开在自管字段之后**：`<AIChatDialogue chats={…} roleConfig={…} {...dialogueProps} />`——展开在后，若 `dialogueProps` 含同名 key 会覆盖。但类型层面 `DialoguePassthroughProps` 已 `Omit` 了自管字段，编译期即拦截。开发态可加 console.warn 做双重保险（契约 SHOULD）。
