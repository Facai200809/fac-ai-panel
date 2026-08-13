// renderers/reasoning-renderer.tsx
// 思考块简陋渲染：用 Collapse 折叠展示思考内容，标题显示「思考过程」。
import React from 'react';
import { Typography, Collapse } from '@douyinfe/semi-ui';
import type { ReasoningRenderProps } from '../types';

/**
 * 思考块简陋渲染。
 * 用 Collapse 折叠展示思考内容，标题显示「思考过程」。
 * 流式中（isStreaming）标题追加省略号指示。
 */
const ReasoningRenderer: React.FC<ReasoningRenderProps> = ({ content, isStreaming }) => {
  const header = isStreaming ? '思考过程…' : '思考过程';
  return (
    <div style={{ margin: '8px 0' }}>
      <Collapse defaultActiveKey={isStreaming ? ['reasoning'] : []} style={{ width: '100%' }}>
        <Collapse.Panel header={header} itemKey="reasoning">
          <Typography.Paragraph style={{ color: 'var(--semi-color-text-2)', margin: 0 }}>
            {content || '（空）'}
          </Typography.Paragraph>
        </Collapse.Panel>
      </Collapse>
    </div>
  );
};

export default ReasoningRenderer;
