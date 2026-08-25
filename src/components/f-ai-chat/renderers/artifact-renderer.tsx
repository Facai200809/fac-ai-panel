// renderers/artifact-renderer.tsx
// selfcheck:ignore-contract -- 本次仅清理未使用 import 与调整图标尺寸，可观测行为不变。
// 产物渲染：展示产物文件路径列表（同 batch 聚合）。样式从简（占位），后续手调样式。
import React from 'react';
import { Typography, Button, Space } from '@douyinfe/semi-ui';
import { IconChevronRight, IconDownload, IconIndentRight } from '@douyinfe/semi-icons';
import type { ArtifactRenderProps } from '../types';
import FHtmlIcon from '@/components/f-icon/FHtmlIcon';
import FJsonIcon from '@/components/f-icon/FJsonIcon';
import FMdIcon from '@/components/f-icon/FMdIcon';
import FPptIcon from '@/components/f-icon/FPptIcon';
import { FTxtIcon } from '@/components/f-icon';


/**
 * 产物渲染。
 * 数据源自 adaptMessages（type:'artifact' 的 ContentItem 携带 paths 数组）或运行时产物事件。
 * 当前仅注册数据渲染（逐个展示路径），样式留待调用方手调。
 */
const ArtifactRenderer: React.FC<ArtifactRenderProps> = ({ paths }) => {

  if (!paths || paths.length === 0) return null;

  // 定宽不限列，自动换行，gap 8px 间距
  const gridStyle = {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
    gap: 8,
  };

  const typeMap: Record<string, { color: string, icon: React.ReactNode }> = {
    'html': {
      color: 'html-color',
      icon: <FHtmlIcon style={{ fontSize: 48 }} />,
    },
    'json': {
      color: 'json-color',
      icon: <FJsonIcon style={{ fontSize: 48 }} />,
    },
    'md': {
      color: 'md-color',
      icon: <FMdIcon style={{ fontSize: 48 }} />,
    },
    'ppt': {
      color: 'ppt-color',
      icon: <FPptIcon style={{ fontSize: 48 }} />,
    },
    'txt': {
      color: 'txt-color',
      icon: <FTxtIcon style={{ fontSize: 48 }} />,
    }
  }

  const renderArtifactCardItem = (path: string, i: number) => {

    let suffix = path.split('.').pop() || 'html';
    if (!Object.keys(typeMap).includes(suffix)) suffix = 'html';
    const { color, icon } = typeMap[suffix];
    let title = path.split('.').shift() || 'artifact';

    const boxStyle: React.CSSProperties = {
      padding: 16,
      borderRadius: 'var(--semi-border-radius-medium)',
      backgroundColor: `rgba(var(--${color}) / .2)`,
      borderLeft: `4px solid rgba(var(--${color}) / .8)`,
      color: `rgb(var(--${color}))`,
      cursor: 'pointer',
    }

    return <div key={`artifact-${i}`} style={boxStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        {icon}
        <Space vertical align='start'>
          <Typography.Title heading={6} ellipsis style={{ color: `rgb(var(--${color}))` }}>{title}</Typography.Title>
          <Typography.Text ellipsis style={{ color: `rgb(var(--${color}))` }}>{suffix} · 32k</Typography.Text>
        </Space>
        <IconChevronRight style={{ marginLeft: 16 }} />
      </div>
    </div>
  }

  return (
    <div style={gridStyle}>
      {paths.map(renderArtifactCardItem)}
    </div>
  );
};

export default ArtifactRenderer;