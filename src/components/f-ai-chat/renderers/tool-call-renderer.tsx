// renderers/tool-call-renderer.tsx
// 单个工具调用渲染：状态标签 + 可展开的调用详情（聚合后的入参 / 结果）。
// 不再有 group 分组——每条 tool_call 独立渲染。
// 无 result → loading（蓝色 + loading 图标）；有 result → 成功（绿色）/ 失败（红色）。
// 折叠形态与 ReasoningRenderer 一致：状态标签 + 单行省略的预览标题，展开看全文，故标签并入 Collapse header。
// 决策依据：ADR-016 决策 4（展示聚合后的 args 与 result，默认折叠）。
import React, { type ReactNode } from 'react';
import { Collapse, Space, Typography } from '@douyinfe/semi-ui';
import type { ToolCallMessage } from '@/schemas/chat';
import {
  IconBell,
  IconBolt,
  IconBook,
  IconClose,
  IconCode,
  IconDelete,
  IconEdit,
  IconFile,
  IconFolderOpen,
  IconLink,
  IconOrderedList,
  IconPuzzle,
  IconSearch,
  IconSpin,
  IconTick,
  IconWrench,
} from '@douyinfe/semi-icons';


/** 单个工具调用渲染的 props */
interface ToolCallRendererProps {
  toolCall: ToolCallMessage;
}

/** 详情文本块样式：等宽由 <pre> 原生提供，此处只用 Semi 设计 token 控制观感与高度 */
const detailTextStyle: React.CSSProperties = {
  margin: 0,
  padding: 'var(--spacing-base)',
  background: 'var(--semi-color-fill-0)',
  borderRadius: 'var(--semi-border-radius-small)',
  whiteSpace: 'pre-wrap',
  wordBreak: 'break-word',
  maxHeight: '20vh',
  overflow: 'auto',
  color: 'var(--semi-color-text-1)',
};

/**
 * 折叠标题预览文本样式：单行省略（与 ReasoningRenderer 的 headerTextStyle 同款）。
 * - whiteSpace/overflow/textOverflow 三件套：超出部分变 "..."（三者缺一不可）
 * - minWidth: 0：本元素是 Space（flex）的子项，默认 min-width:auto 会被 nowrap 文本的
 *   min-content 撑住而拒绝收缩，导致省略号永远不触发；显式置 0 才允许收缩到可用宽度
 */
const headerTextStyle: React.CSSProperties = {
  minWidth: 0,
  margin: 0,
  fontSize: 'var(--tool-message-size)',
  lineHeight: 'var(--tool-message-size)',
  height: 'var(--tool-message-size)',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
};

/** 入参是否可展示（空对象 {} 视同无入参） */
function hasArgs(toolCall: ToolCallMessage): boolean {
  return !!toolCall.args && Object.keys(toolCall.args).length > 0;
}

/** 结果是否可展示（空串视同无结果） */
function hasResult(toolCall: ToolCallMessage): boolean {
  return typeof toolCall.result === 'string' && toolCall.result.length > 0;
}

/** 单个工具调用状态标签 */
const toolCallStatus = (toolCall: ToolCallMessage): "success" | "failed" | "loading" => {
  if (!hasResult(toolCall)) return "loading";
  if (toolCall.is_error) return "failed";
  return "success";
};


const statusIconMap: { success: ReactNode, failed: ReactNode, loading: ReactNode } = {
  success: <IconTick style={{ fontSize: 'var(--tool-message-size)' }} />,
  failed: <IconClose style={{ fontSize: 'var(--tool-message-size)' }} />,
  loading: <IconSpin style={{ fontSize: 'var(--tool-message-size)' }} spin />
}

/**
 * 工具名 → 展示元信息（图标 + 中文别名），用于折叠标题。
 * 图标目前是占位（已从 semi-icons 按语义大致对应挑选），后续可手动逐个替换。
 * 未收录的工具名回退为显示原始 name、不渲染图标。
 */
const toolNameMap: { [key: string]: { icon: ReactNode; alias: string } } = {
  run_script_by_deno: { icon: <IconCode style={{ fontSize: 'var(--tool-message-size)' }} />, alias: '跑脚本' },
  run_script: { icon: <IconCode style={{ fontSize: 'var(--tool-message-size)' }} />, alias: '跑脚本' },
  run_python_script: { icon: <IconCode style={{ fontSize: 'var(--tool-message-size)' }} />, alias: '跑脚本' },
  read_file: { icon: <IconFile style={{ fontSize: 'var(--tool-message-size)' }} />, alias: '读文件' },
  write_file: { icon: <IconEdit style={{ fontSize: 'var(--tool-message-size)' }} />, alias: '写文件' },
  edit_file: { icon: <IconEdit style={{ fontSize: 'var(--tool-message-size)' }} />, alias: '改文件' },
  ls_dir: { icon: <IconFolderOpen style={{ fontSize: 'var(--tool-message-size)' }} />, alias: '查目录' },
  http_request: { icon: <IconLink style={{ fontSize: 'var(--tool-message-size)' }} />, alias: '上网' },
  web_structure: { icon: <IconSearch style={{ fontSize: 'var(--tool-message-size)' }} />, alias: '查资料' },
  web_fetch: { icon: <IconSearch style={{ fontSize: 'var(--tool-message-size)' }} />, alias: '查资料' },
  web_search: { icon: <IconSearch style={{ fontSize: 'var(--tool-message-size)' }} />, alias: '查资料' },
  memory_read: { icon: <IconBook style={{ fontSize: 'var(--tool-message-size)' }} />, alias: '回忆' },
  memory_write: { icon: <IconOrderedList style={{ fontSize: 'var(--tool-message-size)' }} />, alias: '记事' },
  ask_user: { icon: <IconBell style={{ fontSize: 'var(--tool-message-size)' }} />, alias: '提问题' },
  activate_skill: { icon: <IconBolt style={{ fontSize: 'var(--tool-message-size)' }} />, alias: '激活技能' },
  run_skill_script: { icon: <IconPuzzle style={{ fontSize: 'var(--tool-message-size)' }} />, alias: '跑插件' },
  delete_file: { icon: <IconDelete style={{ fontSize: 'var(--tool-message-size)' }} />, alias: '清文件' },
}

/**
 * 单个工具调用渲染。
 * 接收一条合并后的 ToolCallMessage（tool_use + args + 同 id 的 tool_result 已聚合，result 由调用方回填）。
 *
 * 详情区默认折叠：实测单条消息可含数十个工具调用、单条结果上万字（如 activate_skill 返回 11911 字），
 * 全量展开会让对话区彻底失控；折叠形态与 ReasoningRenderer 一致，用户对「可展开详情」已有预期。
 * 标题只给单行省略的入参/结果预览，全文靠展开查看。
 */
const ToolCallRenderer: React.FC<ToolCallRendererProps> = ({ toolCall }) => {

  if (!toolCall) return null;

  const showArgs = hasArgs(toolCall);
  const showResult = hasResult(toolCall);
  const status = toolCallStatus(toolCall)

  const extraInfo = toolCall.args?.comment ? ` | ${toolCall.args.comment}` : ' | AI 偷懒了，没有写调用说明 😛';


  const getToolMeta = () => {
    // 优先用有映射的
    if (toolNameMap[toolCall.name]) return toolNameMap[toolCall.name];
    //判断是否 MCP
    if (toolCall.name.startsWith('mcp__')) {
      // 只取第二段的命名空间
      const namespace = toolCall.name.split('__')[1];
      return { icon: <IconPuzzle style={{ fontSize: 'var(--tool-message-size)' }} />, alias: `MCP · ${namespace}` }
    };
    // 其他情况，回退为显示原始 name、渲染默认图标
    return { icon: <IconWrench style={{ fontSize: 'var(--tool-message-size)' }} />, alias: toolCall.name };
  }

  const toolMeta = getToolMeta();

  return (
    <div style={{ width: '100%', margin: '8px 0' }}>
      <Collapse style={{ width: '100%' }}>
        <Collapse.Panel
          header={<Space align='center' style={{ minWidth: 0 }}>
            {status === "success" ? toolMeta?.icon : statusIconMap[status]}
            <p style={headerTextStyle}>{toolMeta?.alias ?? toolCall.name}{extraInfo}</p>
          </Space>}
          className={`tool-collapse-${status}`}
          itemKey='toolDetail'
        >
          {showArgs && (
            <div style={{ marginBottom: showResult ? 'var(--spacing-base)' : 0 }}>
              <Typography.Text size='small' type='tertiary'>入参</Typography.Text>
              <pre style={detailTextStyle}>{JSON.stringify(toolCall.args, null, 2)}</pre>
            </div>
          )}
          {showResult && (
            <div>
              <Typography.Text size='small' type='tertiary'>结果</Typography.Text>
              {/* 结果保持后端原文：二次格式化会破坏脚本输出、文件路径等原始内容 */}
              <pre style={detailTextStyle}>{toolCall.result}</pre>
            </div>
          )}
        </Collapse.Panel>
      </Collapse>
    </div>
  );
};

export default ToolCallRenderer;
