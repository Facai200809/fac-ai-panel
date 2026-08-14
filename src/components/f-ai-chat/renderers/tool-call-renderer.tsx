// renderers/tool-call-renderer.tsx
// 工具调用组渲染：可折叠面板，每个 ToolCallMessage 渲染为状态标签。
// 无结果 → loading（蓝色 + loading 图标）；有结果 → 成功（绿色）/ 失败（红色）。
import React from 'react';
import { Tag, Collapse, Spin, Space } from '@douyinfe/semi-ui';
import type { ToolCallMessageGroup, ToolCallMessage } from '@/schemas/chat';
import { IconWrench } from '@douyinfe/semi-icons';

/** 单个工具调用状态标签 */
const ToolCallStatus: React.FC<{ toolCall: ToolCallMessage }> = ({ toolCall }) => {

  const hasResult = typeof toolCall.result === 'string' && toolCall.result.length > 0;


  if (!hasResult) {
    // loading：蓝色 + loading 图标
    return (
      <Tag color="light-blue" size="large" shape="circle" style={{ marginTop: 4, marginBottom: 4 }}>
        <Spin size="small" wrapperStyle={{ display: 'inline-flex', verticalAlign: 'middle', marginRight: 4 }} />
        {toolCall.name}
      </Tag>
    );
  }

  if (toolCall.is_error) {
    // 失败：红色
    return (
      <Tag color="red" size="large" shape="circle" style={{ marginTop: 4, marginBottom: 4 }}>
        {toolCall.name}
      </Tag>
    );
  }

  // 成功：绿色
  return (
    <Tag color="green" size="large" shape="circle" style={{ marginTop: 4, marginBottom: 4 }}>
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

  return (
    <div style={{ width: '100%', marginTop: 12, marginBottom: 12 }}>
      <Collapse defaultActiveKey={[]}>
        <Collapse.Panel
          className="tool-collapse"
          header={<Space spacing={'loose'} style={{marginLeft: 8}}>
            <IconWrench />
            工具调用 ({children.length})
          </Space>}
          itemKey="tool_calls" style={{ width: '100%' }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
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
