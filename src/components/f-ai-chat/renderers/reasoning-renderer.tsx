// renderers/reasoning-renderer.tsx
// 思考块简陋渲染：用 Collapse 折叠展示思考内容，标题显示「思考过程」。
import React, { useEffect, useRef } from 'react';
import { Typography, Collapse, Space, Tag } from '@douyinfe/semi-ui';

import type { ReasoningRenderProps } from '../types';
import { IconAIStrokedLevel1 } from '@douyinfe/semi-icons';

/**
 * 思考块简陋渲染。
 * 用 Collapse 折叠展示思考内容，标题显示「思考过程」。
 * 流式中（isStreaming）标题追加省略号指示；聚合多轮（count > 1）标题标注括号轮数。
 */
const ReasoningRenderer: React.FC<ReasoningRenderProps> = ({ contents, isStreaming, count }) => {
  const header = `思考过程 (${count})`;
  // 思考内容滚动到底：内部容器（maxHeight 20vh）独立于对话区大滚动，Semi 不接管，需手动跟随流式增长滚到最底部
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [contents]);
  const childContentStyle: React.CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: 'var(--spacing-base)',
    margin: 'var(--spacing-base)',
    padding: 'var(--spacing-base)',
    background: 'var(--semi-color-fill-0)',
    borderRadius: 'var(--semi-border-radius-small)',
  };
  return (
    <div style={{ margin: '8px 0' }}>
      <Collapse defaultActiveKey={isStreaming ? ['reasoning'] : []} style={{ width: '100%' }}>
        <Collapse.Panel
          className="reasoning-collapse"
          header={<Space spacing={'loose'} style={{ marginLeft: 8 }}>
            <IconAIStrokedLevel1 />
            {header}
          </Space>}
          itemKey="reasoning"
        >
          <div ref={bodyRef} style={{ maxHeight: '20vh', overflowY: 'auto', padding: 0 }}>
            {contents.map((content, index) => (
              <div key={index} style={childContentStyle}>
                <Tag color='blue'>第{index + 1}轮</Tag>
                <Typography.Paragraph type='tertiary'>
                  {content || '（空）'}
                </Typography.Paragraph>
              </div>
            ))}
          </div>
        </Collapse.Panel>
      </Collapse>
    </div>
  );
};

export default ReasoningRenderer;
