// input-configure-area.tsx
// AIChatInput 输入框配置区（输入框左下角）：选模型 / 选 MCP / 选技能 / 选 Agent 四个控件。
// 当前为纯页面占位版本（不接数据）：选项为静态占位数据，选择值由 AIChatInput.Configure 内部状态托管；
// 待后端提供模型 / MCP / 技能 / Agent 列表接口后接入真实数据。
// 参考 Semi 官方示例（配置区域）：https://semi.design/zh-CN/ai/aiChatInput
import React from 'react';
import { AIChatInput } from '@douyinfe/semi-ui';
import { IconFeishuLogo, IconGit, IconFigma } from '@douyinfe/semi-icons';

// ════════════════════════════════════════════
// 占位选项（不接数据）：后续替换为后端真实列表
// ════════════════════════════════════════════

/** 模型占位选项 */
const MODEL_OPTIONS = [
  { value: 'gpt-4o', label: 'GPT-4o' },
  { value: 'claude-3.5', label: 'Claude 3.5 Sonnet' },
];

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

/**
 * 输入框配置区：模型 / MCP / 技能 / Agent 四个选择控件。
 * 须渲染在 AIChatInput 的 renderConfigureArea 中（Configure Provider 包裹）。
 * 每个控件用 `field` 唯一标识；选择值由 AIChatInput.Configure 内部状态托管（占位版不接数据）。
 */
const InputConfigureArea: React.FC = () => {
  const { Configure } = AIChatInput;
  return (
    <>
      <Configure.Select
        field="model"
        initValue="gpt-4o"
        placeholder="选择模型"
        style={{ width: 140 }}
        optionList={MODEL_OPTIONS}
      />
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
export { MODEL_OPTIONS, MCP_OPTIONS, SKILL_OPTIONS, AGENT_OPTIONS };
