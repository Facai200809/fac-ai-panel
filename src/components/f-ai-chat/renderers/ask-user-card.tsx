// renderers/ask-user-card.tsx
// ask_user 问答卡片：按 type（text / single_select / multi_select）渲染输入控件，
// 由 result 有无 + conversationStatus + submitting 决定可交互性，提交时经 onSubmit 上抛 payload。
// 状态逻辑（ADR-005 §5）：disabled = !!result || conversationStatus === 'running' || submitting
// 提交后不清空本地输入（卡片整体置灰，保留用户已填内容，待 TOOL_CALL_RESULT 回填 result）
import React, { useState, useMemo } from 'react';
import { RadioGroup, CheckboxGroup, TextArea, Button, Tag, Typography } from '@douyinfe/semi-ui';
import type { AskUserCardProps } from '../types';

/**
 * ask_user 问答卡片。
 *
 * 不关心数据从哪个通道来（运行时 / 历史），只看 result 有无决定可交互性。
 * - 有 result → disabled 且展示 result 内容
 * - 无 result && 非 running && 非 submitting → 可交互（输入控件 + 提交按钮）
 */
const AskUserCard: React.FC<AskUserCardProps> = ({
  args,
  result,
  conversationStatus,
  submitting = false,
  onSubmit,
}) => {
  const { question, type = 'text', options = [] } = args;

  const hasResult = typeof result === 'string' && result.length > 0;
  // submitting：提交后乐观置灰（不等后端 running 态），保留输入内容供后续回显
  const disabled = hasResult || conversationStatus === 'running' || submitting;

  // ── 本地输入状态（提交后保留，不清空；卡片置灰展示已填内容）──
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
    if (!canSubmit) {
      return;
    }
    if (type === 'text') {
      onSubmit(textValue.trim());
    } else if (type === 'single_select') {
      onSubmit(singleValue);
    } else if (type === 'multi_select') {
      onSubmit(multiValue);
    }
  };

  // multi_select 有 result 时解析为 string[]。
  // result 可能是 JSON 数组字符串（'["X","Z"]'）或逗号拼接（'X,Z'），两种都兼容。
  const multiResultArray: string[] = (() => {
    if (!hasResult || type !== 'multi_select') return [];
    try {
      const parsed: unknown = JSON.parse(result!);
      if (Array.isArray(parsed)) {
        return parsed.filter((o): o is string => typeof o === 'string');
      }
    } catch {
      // 非 JSON，回退到逗号分隔
    }
    return result!.split(',').filter(Boolean);
  })();

  return (
    <div
      style={{
        margin: '8px 0',
        padding: 12,
        borderRadius: 8,
        background: 'var(--semi-color-fill-0)',
      }}
    >
      {/* 问题区 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
        <Tag color="violet" size="small">AI 提问</Tag>
      </div>
      <Typography.Paragraph>{question}</Typography.Paragraph>

      {/* 输入控件区（按 type 分流，disabled 时全部置灰） */}
      {type === 'text' && (
        <TextArea
          value={hasResult ? result! : textValue}
          onChange={(val) => setTextValue(val)}
          disabled={disabled}
          placeholder="请输入回答"
          autosize={{ minRows: 2 }}
        />
      )}
      {type === 'single_select' && (
        <div style={{ marginTop: 12, marginBottom: 12 }}>
          <RadioGroup
            value={hasResult ? result! : singleValue}
            onChange={(e) => setSingleValue(e.target.value)}
            disabled={disabled}
            direction="vertical"
            options={options.map((opt) => ({ label: opt, value: opt }))}
          />
        </div>
      )}
      {type === 'multi_select' && (
        <div style={{ marginTop: 12, marginBottom: 12 }}>
          <CheckboxGroup
            value={hasResult ? multiResultArray : multiValue}
            onChange={(val) => setMultiValue(val as string[])}
            disabled={disabled}
            direction="vertical"
            options={options.map((opt) => ({ label: opt, value: opt }))}
          />
        </div>
      )}

      {/* result 展示（hasResult 且非 text 类型时，在控件下方用 Typography.Text 展示） */}
      {hasResult && type !== 'text' && (
        <Typography.Text type="tertiary" style={{ display: 'block', marginTop: 4 }}>
          已回答：{result}
        </Typography.Text>
      )}

      {/* 提交按钮（disabled 时隐藏） */}
      {!disabled && (
        <Button
          theme="solid"
          disabled={!canSubmit}
          onClick={handleSubmit}
          style={{ marginTop: 8 }}
        >
          提交
        </Button>
      )}
    </div>
  );
};

export default AskUserCard;
