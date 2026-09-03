// renderers/ask-user-card.tsx
// ask_user 问答卡片：按 type（text / single_select / multi_select）渲染输入控件，
// 表单/提交锁以原始 conversationStatus 为权威 + 局部 submitting 乐观锁决定可交互性，提交时经 onSubmit 上抛 payload。
// 状态逻辑：disabled = !!result || conversationStatus === 'running' || submitting（ADR-005 §5，waiting 必须解锁）
// 提交后不清空本地输入（卡片整体置灰，保留用户已填内容，待 TOOL_CALL_RESULT 回填 result）
import React, { useState, useMemo } from 'react';
import { RadioGroup, CheckboxGroup, TextArea, Button, Tag, Typography } from '@douyinfe/semi-ui';
import type { AskUserCardProps } from '../types';

/**
 * ask_user 问答卡片。
 *
 * 不关心数据从哪个通道来（运行时 / 历史），只看 result 有无决定可交互性。
 * 表单/提交锁以后端原始 conversationStatus 为权威（不从 generating/runState 翻译推导，避免把 Waiting 揉进 running）：
 * - 有 result → disabled 且展示 result 内容
 * - 无 result && status !== running && 非 submitting → 可交互（输入控件 + 提交按钮）；
 *   waiting 恰是 ask_user 应可作答的时机，必须解锁
 */
const AskUserCard: React.FC<AskUserCardProps> = ({
  args,
  result,
  conversationStatus,
  onSubmit,
}) => {
  const { question, type = 'text', options = [] } = args;

  const hasResult = typeof result === 'string' && result.length > 0;
  // 以后端原始 conversationStatus 为权威锁定（不从 generating/runState 翻译推导，避免把 Waiting 揉进 running）：
  //   - running：agent 执行中禁用（后端会 422 拒绝提交）；
  //   - waiting：正等用户回答，恰好是 ask_user 应可交互/可提交的时机 → 解锁；
  //   - active/completed/stopped/error：非执行中 → 解锁。
  // submitting：本卡局部乐观锁（提交瞬间置灰防重复，不等后端 running 态），与全局 generating 解耦，避免被全局繁忙态/漏收 interrupt 误锁死。
  const [submitting, setSubmitting] = useState(false);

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
    setSubmitting(true); // 乐观锁：提交瞬间即置灰，防重复提交
    if (type === 'text') {
      onSubmit(textValue.trim());
    } else if (type === 'single_select') {
      onSubmit(singleValue);
    } else if (type === 'multi_select') {
      onSubmit(multiValue);
    }
  };

  // result 出现（resume 回填成功）后复位局部锁；恢复正常展示。
  // 采用渲染期「记录上一值」派生调整（React 官方推荐的 props→state 同步），避免 effect 内 setState（react-hooks/set-state-in-effect）
  const [prevHasResult, setPrevHasResult] = useState(hasResult);
  if (hasResult !== prevHasResult) {
    setPrevHasResult(hasResult);
    if (hasResult) {
      setSubmitting(false);
    }
  }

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
            type="pureCard"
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
          block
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
