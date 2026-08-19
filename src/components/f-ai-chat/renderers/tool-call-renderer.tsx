// renderers/tool-call-renderer.tsx
// 工具调用组渲染：可折叠面板，每个 ToolCallMessage 渲染为状态标签。
// 无结果 → loading（蓝色 + loading 图标）；有结果 → 成功（绿色）/ 失败（红色）。
import React from 'react';
import { Tag, Collapse, Space } from '@douyinfe/semi-ui';
import type { ToolCallMessageGroup, ToolCallMessage } from '@/schemas/chat';
import { IconClose, IconLoading, IconTick, IconWrench } from '@douyinfe/semi-icons';
import type { TagColor } from '@douyinfe/semi-ui/lib/es/tag';

/** 单个工具调用状态标签 */
const ToolCallStatus: React.FC<{ toolCall: ToolCallMessage }> = ({ toolCall }) => {

  const hasResult = typeof toolCall.result === 'string' && toolCall.result.length > 0;

  const renderConfig = (): { icon: React.ReactNode, color: TagColor } => {
    if (!hasResult) return { icon: <IconLoading size='small' spin />, color: 'light-blue' }
    if (toolCall.is_error) return { icon: <IconClose size='small' />, color: 'red' }
    return { icon: <IconTick size='small' />, color: 'green' }
  }

  const { icon, color } = renderConfig();


  return (
    <Tag color={color} suffixIcon={icon} size='large' style={{borderRadius: 4}}>
      {toolCall.name}
    </Tag>
  );
};

/**
 * 工具调用组渲染。
 * 可折叠面板，标题显示工具数量，展开后每个工具调用显示状态标签。
 */
const ToolCallRenderer: React.FC<ToolCallMessageGroup> = ({ children }) => {
  if (!children || children.length === 0) return null;

  // 三列，无限行， gap 4px 间距
  const toolTagGridStyle = {
    margin: 16,
    display: 'grid',
    gridTemplateColumns: 'repeat(4, 1fr)',
    gap: 16,
  };

  return (
    <div style={{ width: '100%', marginTop: 12, marginBottom: 12 }}>
      <Collapse defaultActiveKey={[]}>
        <Collapse.Panel
          className="tool-collapse"
          header={<Space spacing={'loose'} style={{ marginLeft: 8 }}>
            <IconWrench />
            工具调用 ({children.length})
          </Space>}
          itemKey="tool_calls" style={{ width: '100%' }}
        >
          <div style={toolTagGridStyle}>
            {children.map((tc) => (
              <ToolCallStatus key={tc.id} toolCall={tc} />
            ))}
          </div>
        </Collapse.Panel>
      </Collapse>
    </div>
  );
};

export default ToolCallRenderer;
