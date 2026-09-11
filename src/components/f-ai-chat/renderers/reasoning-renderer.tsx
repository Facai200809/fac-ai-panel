// renderers/reasoning-renderer.tsx
// 思考块简陋渲染：用 Collapse 折叠展示思考内容，标题显示「思考过程」。
// 每轮 reasoning 独立成项（ADR-016 / ADR-017），本组件只渲染单轮文本，不做多轮聚合。
import React, { useEffect, useRef } from 'react';
import { Typography, Collapse, Space } from '@douyinfe/semi-ui';

import type { ReasoningRenderProps } from '../types';
import { IconAIStrokedLevel1 } from '@douyinfe/semi-icons';

/**
 * 折叠标题预览文本样式：单行省略。
 * - whiteSpace/overflow/textOverflow 三件套：超出部分变 "..."（三者缺一不可）
 * - minWidth: 0：本元素是 Space（flex）的子项，默认 min-width:auto 会被 nowrap 文本的
 *   min-content 撑住而拒绝收缩，导致省略号永远不触发；显式置 0 才允许收缩到可用宽度
 */
const headerTextStyle: React.CSSProperties = {
  minWidth: 0,
  maxWidth: 'calc(100% - 50px)',
  margin: 0,
  fontSize: 12,
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
};

/**
 * 思考块简陋渲染。
 * 用 Collapse 折叠展示单轮思考内容，标题显示「思考过程」。
 * 流式中（isStreaming）默认展开以便跟随输出。
 */
const ReasoningRenderer: React.FC<ReasoningRenderProps> = ({ content, isStreaming }) => {
  // 思考内容滚动到底：内部容器（maxHeight 20vh）独立于对话区大滚动，Semi 不接管，需手动跟随流式增长滚到最底部
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [content]);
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
          header={<Space align='center' style={{ marginLeft: 8, minWidth: 0 }}>
            <IconAIStrokedLevel1 size='small' />
            <p style={headerTextStyle}>思考 · {content}</p>
          </Space>}
          itemKey="reasoning"
        >
          <div ref={bodyRef} style={{ maxHeight: '20vh', overflowY: 'auto', padding: 0 }}>
            <div style={childContentStyle}>
              <Typography.Paragraph type='tertiary'>
                {content || '（空）'}
              </Typography.Paragraph>
            </div>
          </div>
        </Collapse.Panel>
      </Collapse>
    </div>
  );
};

export default ReasoningRenderer;
