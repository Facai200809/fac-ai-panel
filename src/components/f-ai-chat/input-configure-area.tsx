// input-configure-area.tsx
// AIChatInput 输入框配置区（输入框左下角）：选模型 / 选 MCP / 选技能 / 选 Agent 四个控件。
// 模型控件已接入后端真实 /models 列表（不支 BYOK，见 ADR-011 §5）：选项由 pages 拉取后经
// FAiChatProps.modelOptions 注入，本组件仅消费 props，不 import services（对齐 components 红线）；
// MCP / Skill / Agent 仍为占位（非本期范围）。
// 参考 Semi 官方示例（配置区域）：https://semi.design/zh-CN/ai/aiChatInput
//
// 重要：Semi 的 Configure.Select 显示值由 Configure Context（value[field]）驱动，外部透传的
// value prop 会被 { ...rest } 覆盖忽略。故这里接入 Context，把外部受控 value（选中会话绑定的
// model_id / 用户刚选的模型）写入 model 字段，使模型框显示值能跟随会话切换 / 选模型联动。
import React, { useState, useEffect, useContext, useMemo } from 'react';
import { AIChatInput, Select } from '@douyinfe/semi-ui';
import { IconFeishuLogo, IconGit, IconFigma } from '@douyinfe/semi-icons';
import { Context as ConfigureContext } from '@douyinfe/semi-ui/lib/es/aiChatInput/configure/context';
import type { ModelSelectOption } from '@/schemas/model';
import type { AgentSelectOption } from '@/schemas/agent-management';

/**
 * 无 provider_name 的模型归入的分组标题。Semi 每格分组需有非空 label 才渲染标题行。
 */
const GROUP_FALLBACK = '其他';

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

// ════════════════════════════════════════════
// 配置区组件
// ════════════════════════════════════════════

/** 输入框配置区 props：模型 / agent 选项均由 pages 注入（components 不依赖 services，ADR-011 §5 / ADR-032） */
interface InputConfigureAreaProps {
  /** 模型选择选项（登录用户可见 /models 精简列表）；空数组时不出模型控件 */
  modelOptions?: ModelSelectOption[];
  /** 当前选中 model_id（受控） */
  value?: string;
  /** 模型选择变更回调 */
  onChange?: (modelId: string) => void;
  /** agent 选择选项（登录用户可见已启用 /agent/list 列表）；空数组时不出 agent 控件 */
  agentOptions?: AgentSelectOption[];
  /** 当前选中 agent_id（受控） */
  agentValue?: string;
  /** agent 选择变更回调 */
  onAgentChange?: (agentId: string) => void;
}

/**
 * 输入框配置区：模型 / MCP / 技能 / Agent 四个选择控件。
 * 须渲染在 AIChatInput 的 renderConfigureArea 中（Configure Provider 包裹）。
 * 每个控件用 `field` 唯一标识；模型 / agent 控件为受控（选项来自注入 props，值/变更回调联动 pages），
 * MCP / Skill 仍由 Configure 内部状态托管（占位）。
 */
const InputConfigureArea: React.FC<InputConfigureAreaProps> = ({
  modelOptions = [],
  value,
  onChange,
  agentOptions = [],
  agentValue,
  onAgentChange,
}) => {
  const { Configure } = AIChatInput;
  // Semi Configure Context：Select 显示值实际取自 context.value[field]，外部 value prop 被壳层忽略。
  // 这里读取 context 的真实选中值作为受控显示，并在外部 value（会话切换 / 选模型）变化时回写 context。
  const configure = useContext(ConfigureContext);
  const configureOnChange = configure?.onChange;
  // 用外部 value（优先级更高）驱动显示；否则回退到 Semi Context 已维护的值
  const [displayValue, setDisplayValue] = useState<string | undefined>(value);
  // 受控值显式存在时（含清空的 '')一律采用外部 value；未受控（undefined）才回退本地显示态。
  // 这样会话未绑定模型（value='')时选择框同步清空，不保留上一次选中造成误示。
  const effectiveValue = value !== undefined ? value : displayValue;

  // agent 选择器同模型选择器：受控显示 + 随会话切换 / 选 agent 联动
  const [agentDisplayValue, setAgentDisplayValue] = useState<string | undefined>(agentValue);
  const agentEffectiveValue = agentValue !== undefined ? agentValue : agentDisplayValue;

  // 外部 value 变化（选中绑定 model_id 的会话 / 新选模型 / 清空未绑定）→ 同步到显示态与 Semi Context。
  // 含 value 变 '' 的场景：切到未绑定模型/agent 的会话时清空选择，避免旧值残留。
  useEffect(() => {
    if (value === undefined) return;
    setDisplayValue(value);
    if (configureOnChange) configureOnChange({ model: value });
  }, [value, configureOnChange]);

  // 外部 agentValue 变化（选中绑定 agent_id 的会话 / 清空未绑定）→ 同步到显示态与 Semi Context 的 agent 字段
  useEffect(() => {
    if (agentValue === undefined) return;
    setAgentDisplayValue(agentValue);
    if (configureOnChange) configureOnChange({ agent: agentValue });
  }, [agentValue, configureOnChange]);

  // 按 provider（group）分组模型选项，供 OptGroup 分组渲染。Semi 的 optionList 不支持分组，
  // 需用 OptGroup/Option children 实现（见 getOptionsFromGroup）；无 provider 的归入「其他」。
  const modelGroups = useMemo(() => {
    const map = new Map<string, ModelSelectOption[]>();
    for (const o of modelOptions) {
      const g = o.group || GROUP_FALLBACK;
      const list = map.get(g) ?? [];
      list.push(o);
      map.set(g, list);
    }
    return [...map.entries()];
  }, [modelOptions]);

  return (
    <>
      {/* 模型控件：选项来自注入，按 provider 分组渲染；空列表时为空态，不再渲染 gpt-4o/claude-3.5 占位 */}
      {modelOptions.length > 0 && (
        <Configure.Select
          field="model"
          position="top"
          value={effectiveValue}
          placeholder="选择模型"
          style={{ width: 200 }}
          onChange={(v: string) => {
            // 用户手动选择：更新本地显示态（Context 由 Semi 内部维护）+ 通知外部回链
            setDisplayValue(v as string);
            onChange?.(v as string);
          }}
        >
          {modelGroups.map(([groupName, options]) => (
            <Select.OptGroup key={groupName} label={groupName}>
              {options.map((o) => (
                <Select.Option key={o.value} value={o.value} label={o.label}>
                  {o.label}
                </Select.Option>
              ))}
            </Select.OptGroup>
          ))}
        </Configure.Select>
      )}

      {/* agent 控件：选项来自注入（已启用 /agent/list），受控（value=agent_id，变更回调上报）；空列表为空态 */}
      {agentOptions.length > 0 && (
        <Configure.Select
          field="agent"
          position="top"
          value={agentEffectiveValue}
          placeholder="选择 Agent"
          style={{ width: 200 }}
          onChange={(v: string) => {
            setAgentDisplayValue(v as string);
            onAgentChange?.(v as string);
          }}
        >
          {agentOptions.map((o) => (
            <Select.Option key={o.value} value={o.value} label={o.label} title={o.description}>
              {o.label}
            </Select.Option>
          ))}
        </Configure.Select>
      )}
    </>
  );
};

export default InputConfigureArea;
export type { InputConfigureAreaProps };
export { MCP_OPTIONS, SKILL_OPTIONS };
