// renderers/file-renderer.tsx
// 用户上传文件块渲染：单文件卡片（一行一个文件），复用 ArtifactCardItem 卡片视觉。
// 数据元素为 `{ type:'file', path }`（对齐后端 file 块，仅存 workspace 相对路径）。
// resolveArtifact 会从 path 推导后缀与标题（无 size 时缺省展示后缀）。
import React from 'react';
import { ArtifactCardItem } from './artifact-renderer';

/** file 块渲染：单文件卡片（基于 path 推导图标/标题/后缀），复用产物卡片视觉 */
const FileRenderer: React.FC<{ path: string }> = ({ path }) => {
  if (!path) return null;
  return <div style={{ width: 250 }}>
    <ArtifactCardItem artifact={{ path }} index={0} />
  </div>;
};

export default FileRenderer;