// input-configure-area.tsx
// AIChatInput 输入框配置区（输入框左下角）：选模型 / 选 MCP / 选技能 / 选 Agent 四个控件。
// 模型控件已接入后端真实 /models 列表（不支 BYOK，见 ADR-011 §5）：选项由 pages 拉取后经
// FAiChatProps.modelOptions 注入，本组件仅消费 props，不 import services（对齐 components 红线）；
// MCP / Skill / Agent 仍为占位（非本期范围）。
// 参考 Semi 官方示例（配置区域）：https://semi.design/zh-CN/ai/aiChatInput
import React from 'react';
import { AIChatInput } from '@douyinfe/semi-ui';
import { IconFeishuLogo, IconGit, IconFigma } from '@douyinfe/semi-icons';
import type { ModelSelectOption } from '@/schemas/model';

// ════════════════════════════════════════════
// 占位选项（不接数据，非本期范围）：后续替换为后端真实列表
// ════════════════════════════════════════════

/** MCP 占位选项（对齐 Configure.Mcp 的 McpOption：value / label / icon） */
const MCP_OPTIONS = [
  { value: 'feishu', label: '飞书文档 MCP', icon: <IconFeishuLogo /> },
  { value: 'github', label: 'GitHub MCP', icon: <IconGit /> },
  { value: 'figma', label: 'Figma MCP', icon: <IconFigma /> },
];

/** 技能占位选项 */
const SKILL_OPTIONS = [
  { value: 'code-review', label: '代码评审技能' },
  { value: 'doc-draft', label: '文档撰写技能' },
];

/** Agent 占位选项 */
const AGENT_OPTIONS = [
  { value: 'agent-basic', label: '基础助手' },
  { value: 'agent-super', label: '超级助手' },
];

// ════════════════════════════════════════════
// 配置区组件
// ════════════════════════════════════════════

/** 输入框配置区 props：模型选项由 pages 注入（components 不依赖 services，ADR-011 §5） */
interface InputConfigureAreaProps {
  /** 模型选择选项（登录用户可见 /models 精简列表）；空数组时不出模型控件 */
  modelOptions?: ModelSelectOption[];
  /** 当前选中 model_id（受控） */
  value?: string;
  /** 选择变更回调 */
  onChange?: (modelId: string) => void;
}

/**
 * 输入框配置区：模型 / MCP / 技能 / Agent 四个选择控件。
 * 须渲染在 AIChatInput 的 renderConfigureArea 中（Configure Provider 包裹）。
 * 每个控件用 `field` 唯一标识；模型控件为受控（optionList 来自注入 props，值/变更回调联动 pages），
 * MCP / Skill / Agent 仍由 Configure 内部状态托管（占位）。
 */
const InputConfigureArea: React.FC<InputConfigureAreaProps> = ({ modelOptions = [], value, onChange }) => {
  const { Configure } = AIChatInput;
  return (
    <>
      {/* 模型控件：options 来自注入；空列表时为空态，不再渲染 gpt-4o/claude-3.5 占位 */}
      {modelOptions.length > 0 && (
        <Configure.Select
          field="model"
          value={value}
          placeholder="选择模型"
          style={{ width: 160 }}
          optionList={modelOptions}
          onChange={onChange}
        />
      )}
      <Configure.Mcp options={MCP_OPTIONS} showConfigure={false} onConfigureButtonClick={() => undefined} />
      <Configure.Select
        field="skill"
        placeholder="选择技能"
        style={{ width: 130 }}
        optionList={SKILL_OPTIONS}
      />
      <Configure.Select
        field="agent"
        placeholder="选择 Agent"
        style={{ width: 130 }}
        optionList={AGENT_OPTIONS}
      />
    </>
  );
};

export default InputConfigureArea;
export type { InputConfigureAreaProps };
export { MCP_OPTIONS, SKILL_OPTIONS, AGENT_OPTIONS };
