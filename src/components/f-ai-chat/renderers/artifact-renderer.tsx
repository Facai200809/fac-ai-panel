// renderers/artifact-renderer.tsx
// 产物渲染：卡片化展示产物条目列表（同 batch 聚合或会话产物列表共用）。
// 数据元素为 { path, suffix?, size? }（对齐 openapi ConversationArtifact / ContentBlock::Artifact）。
// 优先使用后端返回的 suffix/size；旧数据缺省时才从 path 推导后缀、size 缺省则省略展示。
import React from 'react';
import { Typography, Space } from '@douyinfe/semi-ui';
import type { Artifact } from '@/schemas/chat';
import {
  FCsvIcon,
  FExcelIcon,
  FHtmlIcon,
  FJsonIcon,
  FMdIcon,
  FPdfIcon,
  FPptIcon,
  FTxtIcon,
  FWordIcon,
} from '@/components/f-icon';
import { IconChevronRight } from '@douyinfe/semi-icons';
import FUnknownIcon from '@/components/f-icon/FUnknownIcon';

interface IconMeta {
  color: string;
  icon: React.ReactNode;
}

/** 文件后缀 → 卡片样式（图标 + 主题色）；颜色变量见 index.css `--*-color` */
const IconSize = 48;
const TYPE_MAP: Record<string, IconMeta> = {
  csv: { color: 'csv-color', icon: <FCsvIcon style={{ fontSize: IconSize }} /> },
  excel: { color: 'excel-color', icon: <FExcelIcon style={{ fontSize: IconSize }} /> },
  xlsx: { color: 'excel-color', icon: <FExcelIcon style={{ fontSize: IconSize }} /> },
  xls: { color: 'excel-color', icon: <FExcelIcon style={{ fontSize: IconSize }} /> },
  html: { color: 'html-color', icon: <FHtmlIcon style={{ fontSize: IconSize }} /> },
  json: { color: 'json-color', icon: <FJsonIcon style={{ fontSize: IconSize }} /> },
  md: { color: 'md-color', icon: <FMdIcon style={{ fontSize: IconSize }} /> },
  pdf: { color: 'pdf-color', icon: <FPdfIcon style={{ fontSize: IconSize }} /> },
  ppt: { color: 'ppt-color', icon: <FPptIcon style={{ fontSize: IconSize }} /> },
  pptx: { color: 'ppt-color', icon: <FPptIcon style={{ fontSize: IconSize }} /> },
  txt: { color: 'txt-color', icon: <FTxtIcon style={{ fontSize: IconSize }} /> },
  word: { color: 'word-color', icon: <FWordIcon style={{ fontSize: IconSize }} /> },
  doc: { color: 'word-color', icon: <FWordIcon style={{ fontSize: IconSize }} /> },
  docx: { color: 'word-color', icon: <FWordIcon style={{ fontSize: IconSize }} /> },
  unknown: { color: 'unknown-color', icon: <FUnknownIcon style={{ fontSize: IconSize }} /> },
};

/** 默认兜底样式（未能识别后缀时） */
const DEFAULT_META: IconMeta = { color: 'unknown-color', icon: <FUnknownIcon style={{ fontSize: IconSize }} /> };

/** 从 path 推导后缀（去点小写；无扩展名返回空串） */
function deriveSuffix(path: string): string {
  const base = path.split('/').pop() ?? path;
  const idx = base.lastIndexOf('.');
  if (idx <= 0 || idx === base.length - 1) return '';
  return base.slice(idx + 1).toLowerCase();
}

/** 从 path 推导展示标题（取文件名去扩展名；缺省用 path 本身兜底） */
function deriveTitle(path: string): string {
  const base = path.split('/').pop() ?? path;
  const idx = base.lastIndexOf('.');
  if (idx <= 0) return base;
  return base.slice(0, idx) || base;
}

/** 归一化单个产物条目：{ suffix, size } 取真实值，缺省走 path 推导 / 省略 */
function resolveArtifact(item: Artifact): { title: string; suffix: string; size?: string; meta: IconMeta } {
  const suffix = item.suffix ?? deriveSuffix(item.path);
  const meta = TYPE_MAP[suffix] ?? DEFAULT_META;
  return {
    title: deriveTitle(item.path),
    suffix: suffix || 'file',
    size: item.size,
    meta,
  };
}

const renderArtifactCard = (item: Artifact, i: number, onClick?: (a: Artifact) => void) => {
  const { title, suffix, size, meta } = resolveArtifact(item);
  const { color, icon } = meta;

  const boxStyle: React.CSSProperties = {
    padding: 16,
    borderRadius: 'var(--semi-border-radius-medium)',
    backgroundColor: `rgba(var(--${color}) / .2)`,
    borderLeft: `4px solid rgba(var(--${color}) / .8)`,
    color: `rgb(var(--${color}))`,
    // 无回调时保持非可点样式（cursor 不变），避免误引导
    cursor: onClick ? 'pointer' : 'default',
  };

  return (
    <div key={`artifact-${i}`} style={boxStyle} onClick={onClick ? () => onClick(item) : undefined}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Space spacing={24} style={{ maxWidth: 'calc(100% - 48px)' }}>
          {icon}
          <Space vertical align="start" style={{ minWidth: 0 }}>
            <Typography.Title heading={6} ellipsis style={{ color: `rgb(var(--${color}))`, margin: 0, maxWidth: '100%' }}>
              {title}
            </Typography.Title>
            <Typography.Text ellipsis style={{ color: `rgb(var(--${color}))` }}>
              {size ? `${suffix} · ${size}` : suffix}
            </Typography.Text>
          </Space>
        </Space>
        <IconChevronRight style={{ color: `rgb(var(--${color}))` }} size={'large'} />
      </div>
    </div>
  );
};

export const ArtifactCardItem: React.FC<{
  artifact: Artifact;
  index: number;
  /** 点击卡片回调（pages 注入，打开全局预览；可选） */
  onClick?: (artifact: Artifact) => void;
}> = ({ artifact, index, onClick }) => {
  return renderArtifactCard(artifact, index, onClick);
};

/**
 * 产物渲染。数据源自 adaptMessages（type:'artifacts' 的 ContentItem 携带 artifacts 数组）或会话产物列表。
 * 点击卡片通过 onArtifactClick 上抛，由 pages 打开全局预览（ADR-012 决策 3）。
 */
const ArtifactRenderer: React.FC<{
  artifacts: Artifact[];
  /** 透传卡片点击回调（pages 注入） */
  onArtifactClick?: (artifact: Artifact) => void;
}> = ({ artifacts, onArtifactClick }) => {
  const items = artifacts ?? [];
  if (items.length === 0) return null;

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, 350px)',
        gap: 8,
      }}
    >
      {items.map((item, i) => renderArtifactCard(item, i, onArtifactClick))}
    </div>
  );
};

export default ArtifactRenderer;