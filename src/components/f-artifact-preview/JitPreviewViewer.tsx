// f-artifact-preview/JitPreviewViewer.tsx
// jit-viewer 封装（重型：依赖 three/pdfjs-dist/dxf-viewer）。独立模块 + default export，
// 供外层 React.lazy 动态导入，避免这些重库进入主包首屏。状态归口本文件。
// 决策依据：ADR-012 决策 1。
import React, { useEffect, useRef, useState } from 'react';
import { Empty } from '@douyinfe/semi-ui';
import { createViewer, detectFileType, type ViewerInstance } from 'jit-viewer';
import 'jit-viewer/style.css';

interface JitPreviewViewerProps {
  blob: Blob;
  filename: string;
}

/** 非 PPTX 产物预览主体：blob 就绪后挂载 Viewer 实例；渲染期错误由组件内部兜底展示（不白屏） */
const JitPreviewViewer: React.FC<JitPreviewViewerProps> = ({ blob, filename }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<ViewerInstance | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);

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
      toolbar: true,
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

  return <div ref={containerRef} style={{ width: '100%', height: '100%' }} />;
};

export default JitPreviewViewer;