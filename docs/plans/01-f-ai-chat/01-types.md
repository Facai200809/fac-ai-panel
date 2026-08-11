# 步骤 01：types.ts — 类型定义与常量

> 文件：`src/components/f-ai-chat/types.ts`
> 依赖：无（基础步骤，所有后续步骤依赖本步骤）

---

## 目标

定义 `FAiChat` 组件的全部对外类型（props、配置、渲染覆盖）与内置常量（`DEFAULT_ROLE_CONFIG`），作为后续步骤的类型契约基础。

---

## 模块结构

```
src/components/f-ai-chat/
└── types.ts    ← 本步骤唯一文件
```

---

## 核心定义

```typescript
// types.ts
import type { ComponentProps } from 'react';
import type { AbstractAgent, RunAgentInput, RunAgentParameters } from '@ag-ui/client';
import type { AIChatDialogue, AIChatInput } from '@douyinfe/semi-ui';

// ════════════════════════════════════════════
// 运行状态
// ════════════════════════════════════════════

/** 组件运行状态，映射 ag-ui 生命周期 */
type AgUiChatRunState = 'idle' | 'running' | 'error' | 'cancelled';

// ════════════════════════════════════════════
// Semi 原生 props 透传类型（从组件实例派生）
// ════════════════════════════════════════════

/** AIChatDialogue 原生 props，排除组件自管字段 */
type DialoguePassthroughProps = Omit<
  ComponentProps<typeof AIChatDialogue>,
  'chats' | 'roleConfig' | 'onChatsChange'   // 组件自管，透传时忽略
>;

/** AIChatInput 原生 props，排除组件自管字段 */
type InputPassthroughProps = Omit<
  ComponentProps<typeof AIChatInput>,
  'generating' | 'onMessageSend' | 'onStopGenerate'  // 组件自管
>;

// ════════════════════════════════════════════
// 渲染覆盖类型
// ════════════════════════════════════════════

/** 工具调用渲染 props */
interface ToolCallRenderProps {
  toolCallId: string;
  toolCallName: string;
  args?: Record<string, unknown>;
  result?: string;
}

/** 思考块渲染 props */
interface ReasoningRenderProps {
  content: string;
  isStreaming?: boolean;
}

/** 步骤渲染 props */
interface StepRenderProps {
  stepName: string;
  isActive?: boolean;
}

/** 自定义渲染覆盖项——pages 可注入精装版替换简陋默认 */
interface AgUiRendererOverrides {
  /** 工具调用渲染（默认用 ToolCallRenderer） */
  toolCall?: (props: ToolCallRenderProps) => React.ReactNode;
  /** 思考块渲染（默认用 ReasoningRenderer） */
  reasoning?: (props: ReasoningRenderProps) => React.ReactNode;
  /** 步骤渲染（默认用 StepRenderer） */
  step?: (props: StepRenderProps) => React.ReactNode;
}

// ════════════════════════════════════════════
// FAiChatProps — 主组件 props
// ════════════════════════════════════════════

/**
 * FAiChat 组件 props。
 * 最小必填仅 `agent`；其余内置默认或选填。
 */
interface FAiChatProps {
  // ── 最小必填 ──
  /** ag-ui agent 实例，由 pages 构造注入 */
  agent: AbstractAgent;

  // ── 身份（内置默认）──
  /** 角色配置，内置 DEFAULT_ROLE_CONFIG */
  roleConfig?: ComponentProps<typeof AIChatDialogue>['roleConfig'];

  // ── Semi 原生透传 ──
  /** 透传 AIChatDialogue 原生 props */
  dialogueProps?: DialoguePassthroughProps;
  /** 透传 AIChatInput 原生 props */
  inputProps?: InputPassthroughProps;

  // ── 受控模式 ──
  /** 传入则切换完全受控模式 */
  chats?: ComponentProps<typeof AIChatDialogue>['chats'];
  /** 受控模式消息变更回调（含 ag-ui 增量） */
  onChatsChange?: ComponentProps<typeof AIChatDialogue>['onChatsChange'];

  // ── 半受控 ──
  /** 非受控模式初始消息，默认 [] */
  initialMessages?: ComponentProps<typeof AIChatDialogue>['chats'];

  // ── 发送前转换 ──
  /** 发送前改写 messages 数组（可加 system prompt / 附加上下文 / 改写文本），默认 identity */
  transformInput?: (messages: Message[]) => Message[];

  // ── 运行参数 ──
  /** 透传 agent.runAgent(parameters) 的 tools/context/forwardedProps/resume */
  runParameters?: RunAgentParameters;

  // ── 钩子 ──
  /** 消息列表变更观测回调（受控/半受控均触发） */
  onMessagesChange?: (messages: ComponentProps<typeof AIChatDialogue>['chats']) => void;
  /** 运行状态变更回调 */
  onRunStateChange?: (state: AgUiChatRunState) => void;
  /** 错误回调 */
  onError?: (error: Error) => void;

  // ── 渲染覆盖 ──
  /** 自定义渲染覆盖 */
  renderers?: AgUiRendererOverrides;
  /** 空态节点，默认 Semi Empty */
  emptyState?: React.ReactNode;
  /** 加载态节点，默认 Semi Spin */
  loadingState?: React.ReactNode;

  // ── 杂项 ──
  /** 输入框占位符 */
  placeholder?: string;
  /** 自定义类名 */
  className?: string;
  /** 自定义样式 */
  style?: React.CSSProperties;
}

// ════════════════════════════════════════════
// 内置默认常量
// ════════════════════════════════════════════

/** 内置默认角色配置，允许 pages 引用或扩展后覆盖 */
const DEFAULT_ROLE_CONFIG = {
  user: { name: '我' },
  assistant: { name: 'AI 助手' },
  system: { name: '系统' },
} as const;

// ════════════════════════════════════════════
// 导出
// ════════════════════════════════════════════

export type {
  AgUiChatRunState,
  DialoguePassthroughProps,
  InputPassthroughProps,
  ToolCallRenderProps,
  ReasoningRenderProps,
  StepRenderProps,
  AgUiRendererOverrides,
  FAiChatProps,
};

export { DEFAULT_ROLE_CONFIG };
```

---

## 调用关系

```
types.ts（本步骤）
  ├── 被 use-ag-ui-chat.ts 引用    ← AgUiChatRunState（runState 类型）
  ├── 被 ag-ui-adapter.ts 引用     ← ToolCallRenderProps 等（渲染 props 类型）
  ├── 被 renderers/* 引用          ← ToolCallRenderProps / ReasoningRenderProps / StepRenderProps
  └── 被 index.tsx 引用            ← FAiChatProps / AgUiRendererOverrides / DEFAULT_ROLE_CONFIG
```

---

## 设计要点

1. **`Omit` 排除组件自管字段**：`DialoguePassthroughProps` 用 `Omit` 排除 `chats`/`roleConfig`/`onChatsChange`（组件内部驱动），避免透传时类型冲突。同理 `InputPassthroughProps` 排除 `generating`/`onMessageSend`/`onStopGenerate`。这样透传与自管在类型层面互斥，编译期即防冲突。

2. **`chats` 类型直接复用 Semi 的 `ComponentProps<typeof AIChatDialogue>['chats']`**：不复用 `schemas/chat.ts` 的业务 `ChatMessage`（ADR-002 决策#3：组件不反向耦合业务领域类型）。组件用 Semi 自己的 `Message` 类型。

3. **`DEFAULT_ROLE_CONFIG` 用 `as const`**：保证字面量类型精确，pages 扩展时类型提示友好。

4. **渲染覆盖用函数而非组件**：`AgUiRendererOverrides` 的字段是 `(props) => ReactNode` 而非 `React.FC`，调用方写起来更轻（不必定义组件），且 hook 内部统一调用方式。renderers 子组件本身是 `React.FC`，默认注入即包装为函数。

5. **`RunAgentParameters` 直接复用 ag-ui 类型**：不另造轮子，`runParameters` 字段类型直接引用 `@ag-ui/client` 的导出，保持与 ag-ui API 一致。
