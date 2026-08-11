# 步骤 03：renderers/ — 自定义渲染子组件

> 文件：`src/components/f-ai-chat/renderers/tool-call-renderer.tsx`、`reasoning-renderer.tsx`、`step-renderer.tsx`
> 依赖：[步骤 01](./01-types.md)（引用渲染 props 类型）
> **可与 [步骤 02](./02-ag-ui-adapter.md) 并行**

---

## 目标

实现 3 个简陋版自定义渲染子组件，用于渲染 Semi `AIChatDialogue` 默认不处理的 `ContentItem` 类型（工具调用 / 思考块 / 步骤）。v1 不追求美观，基于 Semi 原生组件 + 设计 token 即可，后续可通过 `renderers` prop 被精装版覆盖。

---

## 模块结构

```
src/components/f-ai-chat/
└── renderers/
    ├── tool-call-renderer.tsx    # 工具调用渲染
    ├── reasoning-renderer.tsx     # 思考块渲染
    └── step-renderer.tsx          # 步骤渲染
```

---

## 核心定义

### tool-call-renderer.tsx

```tsx
// renderers/tool-call-renderer.tsx
import React from 'react';
import { Tag, Typography, Collapse } from '@douyinfe/semi-ui';
import type { ToolCallRenderProps } from '../types';

/**
 * 工具调用简陋渲染。
 * 展示工具名（Tag）+ 参数（JSON）+ 结果（如有）。
 */
const ToolCallRenderer: React.FC<ToolCallRenderProps> = ({ toolCallName, args, result }) => {
  // 结构：
  // ┌──────────────────────────────┐
  // │ 🔧 {toolCallName}            │  ← Tag + 工具名
  // │ 参数: {JSON.stringify(args)}  │  ← Typography.Text + code
  // │ 结果: {result}               │  ← Collapse 折叠（如有 result）
  // └──────────────────────────────┘
  // 实现占位
};

export default ToolCallRenderer;
```

### reasoning-renderer.tsx

```tsx
// renderers/reasoning-renderer.tsx
import React from 'react';
import { Typography, Collapse } from '@douyinfe/semi-ui';
import type { ReasoningRenderProps } from '../types';

/**
 * 思考块简陋渲染。
 * 用 Collapse 折叠展示思考内容，标题显示「思考过程」。
 */
const ReasoningRenderer: React.FC<ReasoningRenderProps> = ({ content, isStreaming }) => {
  // 结构：
  // ┌──────────────────────────────┐
  // │ ▸ 思考过程 {isStreaming && …} │  ← Collapse header
  // │   {content}                  │  ← MarkdownRender 或 Typography.Paragraph
  // └──────────────────────────────┘
  // 实现占位
};

export default ReasoningRenderer;
```

### step-renderer.tsx

```tsx
// renderers/step-renderer.tsx
import React from 'react';
import { Tag, Spin } from '@douyinfe/semi-ui';
import type { StepRenderProps } from '../types';

/**
 * 步骤简陋渲染。
 * 用 Tag 展示步骤名，活跃步骤显示 Spin 指示器。
 */
const StepRenderer: React.FC<StepRenderProps> = ({ stepName, isActive }) => {
  // 结构：
  // ┌──────────────────────┐
  // │ {isActive ? <Spin/> : ✓} {stepName}  │
  // └──────────────────────┘
  // 实现占位
};

export default StepRenderer;
```

---

## 调用关系

```
index.tsx（步骤 05）
  │
  │  构建 AgUiRendererOverrides 默认值：
  │    toolCall:    (props) => <ToolCallRenderer {...props} />
  │    reasoning:   (props) => <ReasoningRenderer {...props} />
  │    step:        (props) => <StepRenderer {...props} />
  │
  │  与 props.renderers 合并（用户覆盖优先）
  │
  └─ 传入 AIChatDialogue 的 renderDialogueContentItem / AIChatDialogue.Step
```

---

## 设计要点

1. **简陋但功能完整**：v1 目标是「能看懂」，不是「好看」。用 Semi `Tag`/`Collapse`/`Typography` 原生组件拼装即可，样式全部用设计 token（`var(--semi-color-*)`），不写 `.less` 文件。后续精装时改 renderer 实现，核心不动。

2. **函数签名对齐 `AgUiRendererOverrides`**：三个组件的 props 分别是 `ToolCallRenderProps`/`ReasoningRenderProps`/`StepRenderProps`（步骤 01 定义），与 `AgUiRendererOverrides` 的函数参数类型一致。在 `index.tsx` 中包装为 `(props) => <XxxRenderer {...props}/>` 即可注入默认覆盖。

3. **工具调用结果用 `Collapse` 折叠**：`result` 可能很长（API 返回 JSON），默认折叠避免撑爆对话区；参数同理。展开后用 `Typography.Text` 的 `code` 样式展示。

4. **思考块默认折叠 + 流式指示**：`isStreaming` 时在标题加省略号动画（或 `Spin` size=small），流式结束后自动展开可选。v1 先做折叠展示。

5. **步骤活跃指示**：`isActive` 时显示 `Spin`（进行中），否则显示 `✓`（完成）。简陋但直观。
