// f-artifact-preview/JitPreviewViewer.tsx
// jit-viewer 封装（重型：依赖 three/pdfjs-dist/dxf-viewer）。独立模块 + default export，
// 供外层 React.lazy 动态导入，避免这些重库进入主包首屏。状态归口本文件。
// 决策依据：ADR-012 决策 1。
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Empty, Button } from '@douyinfe/semi-ui';
import { IconDownload, IconDownloadStroked } from '@douyinfe/semi-icons';
import { createViewer, detectFileType, type FileType, type ToolbarConfig, type ViewerInstance } from 'jit-viewer';
import 'jit-viewer/style.css';

interface JitPreviewViewerProps {
  blob: Blob;
  filename: string;
}

/**
 * 构造 jit-viewer 工具栏配置：仅隐藏其内置「下载」按钮。
 * 原因：jit-viewer 的 downloadFile 在 link.click() 后【同步】revokeObjectURL，
 * Chrome 在 finalize 阶段读不到 blob，下载永远卡在「未确认 .crdownload」。
 * 其余缩放/旋转/全屏/翻页等按钮按各类型的默认项保留。
 */
function buildToolbarConfig(type: FileType): ToolbarConfig {
  // 各类型默认按钮见 jit-viewer 内部（video/model3d 有专属项），此处仅剔除 download
  const defaults: Record<string, string[]> = {
    video: ['zoom', 'fullscreen', 'video'],
    model3d: ['fullscreen', 'model3d'],
  };
  const types = defaults[type] ?? ['zoom', 'rotate', 'fullscreen', 'pagination'];
  // 工具栏只放顶部，底部让位给悬浮下载按钮，避免两者重叠把按钮挡住
  return { items: types.map((t) => ({ type: t })), position: 'top' };
}

/** 非 PPTX 产物预览主体：blob 就绪后挂载 Viewer 实例；渲染期错误由组件内部兜底展示（不白屏） */
const JitPreviewViewer: React.FC<JitPreviewViewerProps> = ({ blob, filename }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<ViewerInstance | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);

  // 安全下载：替代 jit-viewer 内置 download（其 click 后同步 revokeObjectURL 会让 Chrome 卡在 curdownload）
  const handleDownload = useCallback(() => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename || 'download';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    // 延迟撤销：Chrome 在下载 finalize/重命名阶段才读取 blob，立即撤销会卡成「未确认 .crdownload」
    setTimeout(() => {
      link.remove();
      URL.revokeObjectURL(url);
    }, 2000);
  }, [blob, filename]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    // jit-viewer 对纯 Blob 仅按 MIME 识别类型（空 MIME → unknown），
    // 需转为带文件名的 File 才能按扩展名识别（File 是 Blob 子类，下游消费不受影响）
    const file = new File([blob], filename, { type: blob.type || '' });
    // 显式指定文件类型（PPTX 等 Office 渲染对类型/尺寸依赖强，避免自动识别不稳落到 unknown → 全黑）
    const type = detectFileType(file, filename);
    // 用容器实测像素尺寸，而非 '100%' 字符串：
    // pptx 渲染器以「容器宽度 / 幻灯片宽度」计算 scale，若收到字符串或 0 宽 → scale=0 → 幻灯片 0px，露出容器 #000 底色 = 漆黑一片
    const rect = el.getBoundingClientRect();
    const viewer = createViewer({
      target: el,
      file,
      type,
      filename,
      theme: 'light',
      // 复用 preferred toolbar（含 download）→ 改用 buildToolbarConfig 剔除内置下载按钮，规避其 revoke bug
      toolbar: buildToolbarConfig(type),
      width: rect.width > 0 ? rect.width : '100%',
      height: rect.height > 0 ? rect.height : 640,
      onError: (err: Error) => setRenderError(err?.message ?? '产物渲染失败'),
    });
    viewerRef.current = viewer;
    void viewer.mount();
    return () => {
      viewer.destroy();
      viewerRef.current = null;
    };
    // blob/filename 变化即重建实例并复位渲染错误
  }, [blob, filename]);

  if (renderError) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}>
        <Empty title="预览失败" description={renderError} />
      </div>
    );
  }

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      {/* 悬浮安全下载按钮：jit-viewer 内置下载有 revoke bug，改用本组件自实现 */}
      <Button
        icon={<IconDownloadStroked  size='large'/>}
        theme="solid"
        size="large"
        style={{ position: 'absolute', bottom: 16, right: 16, transform: 'translateX(-50%)', zIndex: 10, boxShadow: 'var(--semi-shadow-1)' }}
        aria-label="下载文件"
        onClick={handleDownload}
      />
    </div>
  );
};

export default JitPreviewViewer;