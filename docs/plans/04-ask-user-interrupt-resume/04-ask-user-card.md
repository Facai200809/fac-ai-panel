# 步骤 04：AskUserCard 问答卡片组件

> 文件：`src/components/f-ai-chat/renderers/ask-user-card.tsx`
> 依赖：[步骤 01](./01-schemas.md)（AskUserArgs 类型）、[步骤 02](./02-adapter.md)（AskUserCardProps 类型）

---

## 目标

新增 `AskUserCard` 组件——按 `type`（text / single_select / multi_select）渲染对应输入控件，由 `result` 有无 + `conversation.status` 决定可交互性，提交时经 `onSubmit` 上抛 payload。

---

## 模块结构

```
src/components/f-ai-chat/renderers/
└── ask-user-card.tsx          [新增] 问答卡片（三类型 × 两态）
```

---

## 核心定义

```typescript
import React, { useState, useMemo } from 'react';
import { RadioGroup, CheckboxGroup, TextArea, Button, Tag, Typography } from '@douyinfe/semi-ui';
import type { AskUserCardProps } from '../types';

/**
 * ask_user 问答卡片。
 *
 * 状态逻辑（ADR-005 §5）：
 *   disabled = !!result || conversationStatus === 'running'
 *   有 result → disabled 且展示 result 内容
 *   无 result && 非 running → 可交互（输入控件 + 提交按钮）
 *
 * 不关心数据从哪个通道来（运行时 / 历史），只看 result 有无。
 */
const AskUserCard: React.FC<AskUserCardProps> = ({
  id,
  args,
  result,
  conversationStatus,
  onSubmit,
}) => {
  const { question, type = 'text', options = [] } = args;

  const hasResult = typeof result === 'string' && result.length > 0;
  const disabled = hasResult || conversationStatus === 'running';

  // ── 本地输入状态（提交后清空）──
  const [textValue, setTextValue] = useState('');
  const [singleValue, setSingleValue] = useState<string>('');
  const [multiValue, setMultiValue] = useState<string[]>([]);

  const canSubmit = useMemo(() => {
    if (disabled) return false;
    if (type === 'text') return textValue.trim().length > 0;
    if (type === 'single_select') return singleValue.length > 0;
    if (type === 'multi_select') return multiValue.length > 0;
    return false;
  }, [disabled, type, textValue, singleValue, multiValue]);

  const handleSubmit = () => {
    if (!canSubmit) return;
    if (type === 'text') {
      onSubmit(textValue.trim());
      setTextValue('');
    } else if (type === 'single_select') {
      onSubmit(singleValue);
      setSingleValue('');
    } else if (type === 'multi_select') {
      onSubmit(multiValue);
      setMultiValue([]);
    }
  };

  // ── 渲染 ──
  //（问颢文案始终展示；控件按 type 分流；result 有时展示在控件下方）
};
```

### 渲染结构（JSX 骨架，非完整实现）

```jsx
<div style={{ margin: '8px 0', padding: 12, borderRadius: 8,
              background: 'var(--semi-color-fill-0)' }}>
  {/* 问题区 */}
  <Tag color="violet" size="small">AI 提问</Tag>
  <Typography.Paragraph>{question}</Typography.Paragraph>

  {/* 输入控件区（按 type 分流，disabled 时全部置灰）*/}
  {type === 'text' && (
    <TextArea
      value={hasResult ? result : textValue}
      onChange={setTextValue}
      disabled={disabled}
      placeholder="请输入回答"
      autosize={{ minRows: 2 }}
    />
  )}
  {type === 'single_select' && (
    <RadioGroup
      value={hasResult ? result : singleValue}
      onChange={(e) => setSingleValue(e.target.value)}
      disabled={disabled}
      options={options}
    />
  )}
  {type === 'multi_select' && (
    <CheckboxGroup
      value={hasResult ? (result?.split(',') ?? []) : multiValue}
      onChange={setMultiValue}
      disabled={disabled}
      options={options.map((opt) => ({ label: opt, value: opt }))}
    />
  )}

  {/* result 展示（hasResult 且非 text 类型时，在控件下方用 Typography.Text 展示）*/}
  {hasResult && type !== 'text' && (
    <Typography.Text type="tertiary">已回答：{result}</Typography.Text>
  )}

  {/* 提交按钮（disabled 时隐藏或置灰）*/}
  {!disabled && (
    <Button
      theme="solid"
      disabled={!canSubmit}
      onClick={handleSubmit}
    >
      提交
    </Button>
  )}
</div>
```

导出：

```typescript
export default AskUserCard;
```

---

## 调用关系

```
ask-user-card.tsx
  └──► (被) index.tsx 的 buildContentItemRenderer 注册为 'ask_user' 类型渲染器
         ├── props.conversationStatus ◄── FAiChatProps.conversationStatus（pages 注入）
         └── props.onSubmit ──► index.tsx 构造 ResumeEntry ──► hook.resumeRun
```

---

## 设计要点

1. **卡片纯 result + conversationStatus 驱动**：`disabled = !!result || conversationStatus === 'running'`，不关心数据通道、不关心 runState。这是 ADR-005 §5 的核心——极简两态，可测试性强。

2. **三类型控件用 Semi 原生组件**：`text → TextArea`、`single_select → RadioGroup`、`multi_select → CheckboxGroup`。样式用 `var(--semi-color-*)` token，不硬编码颜色。复用 Semi 组件而非自造，符合 coding-rule 复用优先。

3. **onSubmit 只上抛 payload，不构造 ResumeEntry**：AskUserCard 是纯展示组件，resume 逻辑（ResumeEntry 构造 + agent.runAgent 调用）归 FAiChat/index.tsx。payload 类型 `string | string[]` 由 type 决定，AskUserCard 保证类型正确（text/single→string，multi→string[]）。

4. **hasResult 时 result 直接展示在控件中**：text 类型 result 回填到 TextArea 的 value（disabled），select 类型在控件下方用 Typography.Text 展示。避免重复渲染选中态。

5. **id 字段用于 resume 回填**：AskUserCard 不直接使用 id（仅透传给 onSubmit 闭包），但 FAiChat 的 handleAskUserSubmit 需要用此 id 作为 `ResumeEntry.interruptId`，贯穿「卡片提交 → resume 请求」链路。
