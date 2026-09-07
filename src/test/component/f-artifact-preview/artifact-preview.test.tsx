// ArtifactPreview 纯展示组件测试：三态渲染（空/loading/error）+ viewer 挂载/销毁。
// mock jit-viewer（命令式 SDK）+ mock Semi UI（Spin/Empty/Typography 桩），专注渲染分支。
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

// jit-viewer mock：createViewer 返回可追踪的 mount/destroy
const viewerMock = vi.hoisted(() => ({
  createViewer: vi.fn(),
  mount: vi.fn(),
  destroy: vi.fn(),
}));

vi.mock('jit-viewer', () => ({
  createViewer: (options: unknown) => {
    viewerMock.createViewer(options);
    return { mount: viewerMock.mount, destroy: viewerMock.destroy };
  },
  detectFileType: () => undefined,
}));

// pptx-wasm mock：PPTX 分支应渲染 PresentationViewer（jsdom 不加载 WASM）
vi.mock('pptx-wasm/react', () => ({
  PresentationViewer: () => <div data-testid="pptx-viewer">pptx-wasm</div>,
}));

// Semi UI 桩：只提供 Spin / Empty / Typography.Text
vi.mock('@douyinfe/semi-ui', () => ({
  Spin: (props: { tip?: string }) => <div data-testid="spin">{props.tip}</div>,
  Empty: (props: { title?: string; description?: unknown }) => (
    <div data-testid="empty">
      <div>{props.title}</div>
      <div>{props.description as React.ReactNode}</div>
    </div>
  ),
  Typography: {
    Text: (props: { children?: React.ReactNode }) => <span>{props.children}</span>,
  },
}));

import ArtifactPreview from '@/components/f-artifact-preview';

describe('ArtifactPreview', () => {
  beforeEach(() => {
    viewerMock.createViewer.mockClear();
    viewerMock.mount.mockClear();
    viewerMock.destroy.mockClear();
  });

  it('blob 为 null 时应渲染空（返回 null）', () => {
    const { container } = render(
      <ArtifactPreview blob={null} filename="a.csv" loading={false} error={null} />,
    );
    expect(container.firstChild).toBeNull();
    expect(viewerMock.createViewer).not.toHaveBeenCalled();
  });

  it('loading 时应渲染 Spin 加载提示而非 viewer', () => {
    render(<ArtifactPreview blob={new Blob()} filename="a.csv" loading error={null} />);
    expect(screen.getByTestId('spin')).toBeDefined();
    expect(screen.getByText('产物加载中...')).toBeDefined();
    expect(viewerMock.createViewer).not.toHaveBeenCalled();
  });

  it('error 时应渲染错误提示而非 viewer', () => {
    render(<ArtifactPreview blob={new Blob()} filename="a.csv" loading={false} error="产物加载失败" />);
    expect(screen.getByTestId('empty')).toBeDefined();
    expect(screen.getByText('产物加载失败')).toBeDefined();
    expect(viewerMock.createViewer).not.toHaveBeenCalled();
  });

  it('blob 就绪时应调用 createViewer 并传入 filename，卸载时调用 destroy', () => {
    const { unmount } = render(
      <ArtifactPreview blob={new Blob()} filename="a.docx" loading={false} error={null} />,
    );
    expect(viewerMock.createViewer).toHaveBeenCalledWith(
      expect.objectContaining({ filename: 'a.docx' }),
    );
    expect(viewerMock.mount).toHaveBeenCalled();
    expect(viewerMock.destroy).not.toHaveBeenCalled();

    unmount();
    expect(viewerMock.destroy).toHaveBeenCalled();
  });

  it('应把 blob 转为带文件名的 File 传给 createViewer（否则 jit-viewer 无法按扩展名识别类型）', () => {
    render(<ArtifactPreview blob={new Blob()} filename="教案.md" loading={false} error={null} />);
    const options = viewerMock.createViewer.mock.calls[0][0] as {
      file: File;
      filename: string;
    };
    expect(options.file).toBeInstanceOf(File);
    expect(options.file.name).toBe('教案.md');
    expect(options.filename).toBe('教案.md');
  });

  it('blob/filename 变化时应重建 viewer 实例并复位渲染错误', () => {
    const { rerender } = render(
      <ArtifactPreview blob={new Blob()} filename="a.docx" loading={false} error={null} />,
    );
    expect(viewerMock.createViewer).toHaveBeenCalledTimes(1);
    // 卸载旧实例（cleanup 触发 destroy）后再挂新实例
    rerender(<ArtifactPreview blob={new Blob()} filename="b.docx" loading={false} error={null} />);
    expect(viewerMock.createViewer).toHaveBeenCalledTimes(2);
    expect(viewerMock.createViewer).toHaveBeenLastCalledWith(
      expect.objectContaining({ filename: 'b.docx' }),
    );
    expect(viewerMock.destroy).toHaveBeenCalled();
  });

  it('.pptx 文件名应走 pptx-wasm 分支而非 jit-viewer（jit-viewer 的 PPTX 解析器黑屏，见 ADR-015）', () => {
    render(<ArtifactPreview blob={new Blob()} filename="课件.pptx" loading={false} error={null} />);
    expect(screen.getByTestId('pptx-viewer')).toBeDefined();
    expect(viewerMock.createViewer).not.toHaveBeenCalled();
  });
});
