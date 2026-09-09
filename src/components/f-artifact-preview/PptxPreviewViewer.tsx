// f-artifact-preview/PptxPreviewViewer.tsx
// PPTX 预览封装（重型：pptx-wasm → Rust WASM 解析渲染）。独立模块 + default export，
// 供外层 React.lazy 动态导入，避免 WASM 运行时进入主包首屏。状态归口本文件。
// 决策依据：ADR-012 决策 1。
import React, { useState } from 'react';
import { Button, Empty, Typography } from '@douyinfe/semi-ui';
import { PresentationViewer } from 'pptx-wasm/react';

interface PptxPreviewViewerProps {
  blob: Blob;
  filename: string;
}

/**
 * PPTX 预览：jit-viewer 内嵌的 @vue-office/pptx 解析器对部分 PPTX 静默产出 0 张幻灯片（黑屏，上游
 * 未修复），故 PPTX 类型改走 pptx-wasm（MIT，Rust→WASM 纯前端解析渲染，保真度最佳）。其余类型仍走 jit-viewer。
 * jit-viewer 自带下载按钮（toolbar），自定义渲染器无该能力，故底部工具栏常驻「下载」按钮兜底。
 */
const PptxPreviewViewer: React.FC<PptxPreviewViewerProps> = ({ blob, filename }) => {
  const [slide, setSlide] = useState(0);
  const [slideCount, setSlideCount] = useState(0);
  const [renderError, setRenderError] = useState<string | null>(null);

  /** 下载当前 PPTX：以正确 MIME 重建 Blob（fetch 链路返回空 type），走原文件名触发浏览器下载 */
  const triggerDownload = () => {
    const type = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    const file = blob.type === type ? blob : new Blob([blob], { type });
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename || 'presentation.pptx';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  if (renderError) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}>
        <Empty title="预览失败" description={renderError} />
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ flex: 1, minHeight: 0 }}>
        <PresentationViewer
          src={blob}
          width="100%"
          height="100%"
          fit="contain"
          keyboard
          slide={slide}
          onSlideChange={setSlide}
          onLoad={(info) => setSlideCount(info.slideCount)}
          onError={(err) => setRenderError(err.message)}
        />
      </div>
      {/* 底部工具栏：常驻「下载」兜底（替换 jit-viewer 自带下载）；多页时追加翻页控件 */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: slideCount > 1 ? 'space-between' : 'flex-end',
          gap: 16,
          padding: '8px 0',
          borderTop: '1px solid var(--semi-color-border)',
        }}
      >
        {slideCount > 1 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <Button size="small" disabled={slide <= 0} onClick={() => setSlide((s) => Math.max(0, s - 1))}>
              上一页
            </Button>
            <Typography.Text>
              {slide + 1} / {slideCount}
            </Typography.Text>
            <Button size="small" disabled={slide >= slideCount - 1} onClick={() => setSlide((s) => Math.min(slideCount - 1, s + 1))}>
              下一页
            </Button>
          </div>
        )}
        <Button size="small" icon={<svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M8 1.5a.75.75 0 0 1 .75.75v6.69l2.22-2.22a.75.75 0 1 1 1.06 1.06l-3.5 3.5a.75.75 0 0 1-1.06 0l-3.5-3.5a.75.75 0 1 1 1.06-1.06l2.22 2.22V2.25A.75.75 0 0 1 8 1.5ZM2 11.25a.75.75 0 0 1 .75.75v1.25c0 .414.336.75.75.75h9c.414 0 .75-.336.75-.75V12a.75.75 0 0 1 1.5 0v1.25A2.25 2.25 0 0 1 12.5 15.5h-9a2.25 2.25 0 0 1-2.25-2.25V12a.75.75 0 0 1 .75-.75Z"/></svg>} onClick={triggerDownload}>
          下载
        </Button>
      </div>
    </div>
  );
};

export default PptxPreviewViewer;