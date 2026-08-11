// renderers/step-renderer.tsx
// 步骤简陋渲染：用 Tag 展示步骤名，活跃步骤显示 Spin 指示器，完成显示 ✓。
import React from 'react';
import { Tag, Spin } from '@douyinfe/semi-ui';
import type { StepRenderProps } from '../types';

/**
 * 步骤简陋渲染。
 * 用 Tag 展示步骤名，活跃步骤显示 Spin 指示器，完成显示 ✓。
 */
const StepRenderer: React.FC<StepRenderProps> = ({ stepName, isActive }) => {
  return (
    <Tag size="large" shape="circle" color="white">
      {isActive ? <Spin size="small" /> : <span>✓</span>}
      <span style={{ marginLeft: 4 }}>{stepName}</span>
    </Tag>
  );
};

export default StepRenderer;
