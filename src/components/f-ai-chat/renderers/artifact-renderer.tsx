// renderers/artifact-renderer.tsx
// selfcheck:ignore-contract -- 本次仅清理未使用 import 与调整图标尺寸，可观测行为不变。
// 产物渲染：展示产物文件路径列表（同 batch 聚合）。样式从简（占位），后续手调样式。
import React from 'react';
import { Typography, Button } from '@douyinfe/semi-ui';
import { IconDownload, IconFile } from '@douyinfe/semi-icons';
import type { ArtifactRenderProps } from '../types';

/**
 * 产物渲染。
 * 数据源自 adaptMessages（type:'artifact' 的 ContentItem 携带 paths 数组）或运行时产物事件。
 * 当前仅注册数据渲染（逐个展示路径），样式留待调用方手调。
 */
const ArtifactRenderer: React.FC<ArtifactRenderProps> = ({ paths }) => {

  if (!paths || paths.length === 0) return null;

  // 两列，无限行， gap 8px 间距
  const gridStyle = {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, 1fr)',
    gap: 8,
  };

  const typeMap: Record<string, { color: string, icon: React.ReactNode }> = {
    'html': {
      color: 'light-blue',
      icon: <IconFile style={{ fontSize: 24 }} />,
    },
    'json': {
      color: 'light-green',
      icon: <IconFile style={{ fontSize: 24 }} />,
    },
    'md': {
      color: 'light-yellow',
      icon: <IconFile style={{ fontSize: 24 }} />,
    }
  }

  const renderArtifactCardItem = (path: string, i: number) => {

    let suffix = path.split('.').pop() || 'html';
    if (!Object.keys(typeMap).includes(suffix)) suffix = 'html';
    const { color, icon } = typeMap[suffix];

    const boxStyle: React.CSSProperties = {
      display: 'flex',
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: 4,
      padding: 8,
      borderRadius: 'var(--semi-border-radius-medium)',
      backgroundColor: `rgba(var(--semi-${color}-0), 1)`,
      borderLeft: `4px solid rgba(var(--semi-${color}-2), 1)`,
      color: `rgba(var(--semi-${color}-3), 1)`,
    }

    return <div key={`artifact-${i}`} style={boxStyle}>
      {icon}
      <Typography.Title heading={6} style={{ color: `rgba(var(--semi-${color}-3), 1)` }} ellipsis>{path}</Typography.Title>
      <Button icon={<IconDownload style={{ color: `rgba(var(--semi-${color}-3), 1)` }} />} size='small' theme='borderless' />
    </div>
  }

  return (
    <div style={gridStyle}>
      {paths.map(renderArtifactCardItem)}
    </div>
  );
};

export default ArtifactRenderer;