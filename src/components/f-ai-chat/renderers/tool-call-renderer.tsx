// renderers/tool-call-renderer.tsx
// 工具调用简陋渲染：展示工具名（Tag）+ 参数（JSON）+ 结果（如有，折叠展示）。
import React from 'react';
import { Tag, Typography, Collapse } from '@douyinfe/semi-ui';
import type { ToolCallRenderProps } from '../types';

/**
 * 工具调用简陋渲染。
 * 展示工具名（Tag）+ 参数（JSON）+ 结果（如有）。
 */
const ToolCallRenderer: React.FC<ToolCallRenderProps> = ({ toolCallName, args, result }) => {
  const argsText = args ? JSON.stringify(args, null, 2) : '';
  const hasResult = typeof result === 'string' && result.length > 0;

  return (
    <div style={{ margin: '8px 0' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
        <Tag color="light-blue" size="large" shape="circle">
          🔧 {toolCallName}
        </Tag>
      </div>
      {argsText && (
        <Collapse defaultActiveKey={[]}>
          <Collapse.Panel header="参数" itemKey="args">
            <Typography.Text code={true} type="secondary">
              {argsText}
            </Typography.Text>
          </Collapse.Panel>
        </Collapse>
      )}
      {hasResult && (
        <Collapse defaultActiveKey={[]}>
          <Collapse.Panel header="结果" itemKey="result">
            <Typography.Text type="secondary">{result}</Typography.Text>
          </Collapse.Panel>
        </Collapse>
      )}
    </div>
  );
};

export default ToolCallRenderer;
