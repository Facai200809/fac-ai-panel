// renderers/reasoning-renderer.tsx
// 思考块简陋渲染：用 Collapse 折叠展示思考内容，标题显示「思考过程」。
import React from 'react';
import { Typography, Collapse, Space } from '@douyinfe/semi-ui';
import type { ReasoningRenderProps } from '../types';
import { IconAIStrokedLevel1 } from '@douyinfe/semi-icons';

/**
 * 思考块简陋渲染。
 * 用 Collapse 折叠展示思考内容，标题显示「思考过程」。
 * 流式中（isStreaming）标题追加省略号指示；聚合多轮（count > 1）标题标注括号轮数。
 */
const ReasoningRenderer: React.FC<ReasoningRenderProps> = ({ content, isStreaming, count }) => {
  const base = isStreaming ? '思考过程…' : '思考过程';
  const header = count && count > 1 ? `${base}（${count}轮）` : base;
  return (
    <div style={{ margin: '8px 0' }}>
      <Collapse defaultActiveKey={isStreaming ? ['reasoning'] : []} style={{ width: '100%' }}>
        <Collapse.Panel
          className="reasoning-collapse"
          header={<Space spacing={'loose'} style={{marginLeft: 8}}>
            <IconAIStrokedLevel1 />
            {header}
          </Space>}
          itemKey="reasoning"
        >
          <Typography.Paragraph style={{ color: 'var(--semi-color-text-2)', margin: 0 }}>
            {content || '（空）'}
          </Typography.Paragraph>
        </Collapse.Panel>
      </Collapse>
    </div>
  );
};

export default ReasoningRenderer;
