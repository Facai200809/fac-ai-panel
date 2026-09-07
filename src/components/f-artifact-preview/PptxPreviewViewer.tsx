// f-artifact-preview/PptxPreviewViewer.tsx
// PPTX 预览封装（重型：pptx-wasm → Rust WASM 解析渲染）。独立模块 + default export，
// 供外层 React.lazy 动态导入，避免 WASM 运行时进入主包首屏。状态归口本文件。
// 决策依据：ADR-012 决策 1。
import React, { useState } from 'react';
import { Button, Empty, Typography } from '@douyinfe/semi-ui';
import { PresentationViewer } from 'pptx-wasm/react';

interface PptxPreviewViewerProps {
  blob: Blob;
}

/**
 * PPTX 预览：jit-viewer 内嵌的 @vue-office/pptx 解析器对部分 PPTX 静默产出 0 张幻灯片（黑屏，上游
 * 未修复），故 PPTX 类型改走 pptx-wasm（MIT，Rust→WASM 纯前端解析渲染，保真度最佳）。其余类型仍走 jit-viewer。
 */
const PptxPreviewViewer: React.FC<PptxPreviewViewerProps> = ({ blob }) => {
  const [slide, setSlide] = useState(0);
  const [slideCount, setSlideCount] = useState(0);
  const [renderError, setRenderError] = useState<string | null>(null);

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
      {slideCount > 1 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 16,
            padding: '8px 0',
            borderTop: '1px solid var(--semi-color-border)',
          }}
        >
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
    </div>
  );
};

export default PptxPreviewViewer;