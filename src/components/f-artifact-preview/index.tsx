// 产物预览容器：按需加载 jit-viewer / pptx-wasm 重型渲染器（React.lazy 动态导入，
// 两者依赖 three/pdfjs/dxf 与 WASM 运行时，不应进入主包首屏）。
// 纯展示组件：数据（blob/filename/loading/error）由 pages 注入，不依赖 stores / apis（coding-rule §1）。
// 决策依据：ADR-012 决策 1/4。
import { lazy, Suspense, type ComponentType } from 'react';
import { Empty, Spin, Typography } from '@douyinfe/semi-ui';

// 懒加载：chunk 在首次打开产物预览时才下载，从首屏剥离 three(≈700K)+jit-viewer 与 pptx-wasm(WASM)。
const JitPreviewViewer = lazy(() => import('./JitPreviewViewer'));
const PptxPreviewViewer = lazy(() => import('./PptxPreviewViewer'));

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

// 就绪渲染器类型：blob 必填、filename 必填（ppt 用不到但由外层统一回传），统一由外层挂载时回传
type Renderer = ComponentType<{ blob: Blob; filename: string }>;

const ArtifactPreview: React.FC<ArtifactPreviewProps> = ({ blob, filename, loading, error }) => {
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
        <Empty title="预览失败" description={<Typography.Text type="danger">{error}</Typography.Text>} />
      </div>
    );
  }

  // 未选中 / 空数据 → 不渲染（Layout 侧已用 SideSheet 显隐控制）
  if (!blob) return null;

  // 就绪 → 按类型分发渲染：PPTX 走 pptx-wasm，其余走 jit-viewer（jit-viewer 的 PPTX 解析器黑屏，见 PptxPreviewViewer 注释）
  const R: Renderer = /\.pptx$/i.test(filename) ? PptxPreviewViewer : JitPreviewViewer;
  return (
    <Suspense
      fallback={
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}>
          <Spin size="large" tip="正在加载预览器..." />
        </div>
      }
    >
      <R blob={blob} filename={filename} />
    </Suspense>
  );
};

export default ArtifactPreview;