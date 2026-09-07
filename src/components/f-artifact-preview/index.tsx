// 产物预览容器：包装 jit-viewer（命令式 createViewer + mount/destroy）。
// 纯展示组件：数据（blob/filename/loading/error）由 pages 注入，不依赖 stores / apis（coding-rule §1）。
// 决策依据：ADR-012 决策 1/4。
import React, { useEffect, useRef, useState } from 'react';
import { Button, Empty, Spin, Typography } from '@douyinfe/semi-ui';
import { createViewer, detectFileType, type ViewerInstance } from 'jit-viewer';
import { PresentationViewer } from 'pptx-wasm/react';
import 'jit-viewer/style.css';

interface ArtifactPreviewProps {
  /** 产物二进制（null = 未就绪） */
  blob: Blob | null;
  /** 展示文件名（含后缀，供 jit-viewer 类型识别；从 path 末段推导） */
  filename: string;
  /** 拉取中 */
  loading: boolean;
  /** 拉取/渲染错误信息（null = 无） */
  error: string | null;
}

/** 预览主体：blob 就绪后挂载 Viewer 实例；渲染期错误由组件内部兜底展示（不白屏） */
const PreviewViewer: React.FC<{ blob: Blob; filename: string }> = ({ blob, filename }) => {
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

/**
 * PPTX 预览：jit-viewer 内嵌的 @vue-office/pptx 解析器对部分 PPTX 静默产出 0 张幻灯片（黑屏，上游
 * 未修复），故 PPTX 类型改走 pptx-wasm（MIT，Rust→WASM 纯前端解析渲染，保真度最佳）。其余类型仍走 jit-viewer。
 */
const PptxViewer: React.FC<{ blob: Blob }> = ({ blob }) => {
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

const ArtifactPreview: React.FC<ArtifactPreviewProps> = ({ blob, filename, loading, error }) => {
  // 未选中 / 空数据 → 不渲染（Layout 侧已用 SideSheet 显隐控制）
  if (!blob) return null;

  // 拉取中 → Spin
  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}>
        <Spin size="large" tip="产物加载中..." />
      </div>
    );
  }

  // 出错 → 友好提示（不白屏，ADR-012 负面后果缓解）
  if (error) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}>
        <Empty
          title="预览失败"
          description={
            <Typography.Text type="danger">{error}</Typography.Text>
          }
        />
      </div>
    );
  }

  // 就绪 → 按类型分发渲染：PPTX 走 pptx-wasm，其余走 jit-viewer（jit-viewer 的 PPTX 解析器黑屏，见 PptxViewer 注释）
  return /\.pptx$/i.test(filename) ? <PptxViewer blob={blob} /> : <PreviewViewer blob={blob} filename={filename} />;
};

export default ArtifactPreview;
