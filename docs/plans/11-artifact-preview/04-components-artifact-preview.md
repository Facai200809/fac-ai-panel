# 步骤 04：components/f-artifact-preview —— jit-viewer 纯展示包装

> 文件：`src/components/f-artifact-preview/index.tsx`（新建）
> 依赖：[步骤 01](./01-deps-schemas.md)

---

## 目标

新建 `f-artifact-preview` 组件：接收 `{ blob, filename, loading, error }` props，命令式挂载 / 销毁 jit-viewer，渲染 loading（Spin）/ 错误（Empty）/ 就绪（Viewer）三态。**纯展示，不依赖 stores / apis**（红线），数据由 Layout 注入。

---

## 模块结构

```
src/components/
└── f-artifact-preview/
    └── index.tsx   ← 新建：ArtifactPreview（React.FC，export default）
```

---

## 核心定义

```tsx
// src/components/f-artifact-preview/index.tsx
// 产物预览容器：包装 jit-viewer（命令式 createViewer + mount/destroy）。
// 纯展示组件：数据（blob/filename/loading/error）由 pages 注入，不依赖 stores / apis（coding-rule §1）。
// 决策依据：ADR-012 决策 1/4。
import React, { useEffect, useRef, useState } from 'react';
import { Empty, Spin, Typography } from '@douyinfe/semi-ui';
import { createViewer, type ViewerInstance } from 'jit-viewer';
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
    if (!containerRef.current) return;
    const viewer = createViewer({
      target: containerRef.current,
      file: blob,
      filename,
      theme: 'light',
      toolbar: true,
      width: '100%',
      height: '100%',
      onError: (err: Error) => setRenderError(err?.message ?? '产物渲染失败'),
    });
    viewerRef.current = viewer;
    void viewer.mount();
    return () => {
      viewer.destroy();
      viewerRef.current = null;
    };
    // blob/filename 变化即重建实例并复位渲染错误
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  // 就绪 → 渲染 Viewer
  return <PreviewViewer blob={blob} filename={filename} />;
};

export default ArtifactPreview;
```

---

## 调用关系

```
pages/layout/index.tsx（SideSheet 内）
        │  props: { blob, filename, loading, error }
        ▼
ArtifactPreview
        ├─ loading  → <Spin />
        ├─ error    → <Empty />（不白屏）
        └─ 就绪     → PreviewViewer（createViewer → mount / destroy）
```

---

## 设计要点

1. **命令式 createViewer 而非 React 组件**：jit-viewer 是 SDK 风格（`createViewer` + `mount`/`destroy`），无官方 React 组件，故用 `useRef` + `useEffect` 包一层；卸载时 `destroy()` 释放（避免内存泄漏 / 重复监听）。
2. **纯展示 + 三态渲染**：`blob` 为空 → null；`loading` → Spin；`error` → Empty 友好提示（ADR 负面后果「渲染失败展示友好提示而非白屏」）；就绪 → Viewer。数据全部来自 props，组件自身零拉取、零 store 依赖。
3. **`filename` 必传**：jit-viewer 靠文件名后缀 dispatch 渲染器（docx/xlsx/pdf/...），Blob 无可靠 MIME，必须从 path 末段取文件名传入。
4. **渲染期错误组件内部兜底**：jit-viewer 的 `onError` 在渲染期触发（父级 hook 只负责拉取期错误）；`PreviewViewer` 用内部 `renderError` 状态就地展示 Empty，避免把渲染错误跨层回传 parent、也避免两处错误状态互相覆盖。拉取错误（父级）与渲染错误（内部）各管一段，职责清晰。
5. **Semi-UI 优先**：loading / 错误态用 Semi `Spin` / `Empty`，样式走设计 token，不手写硬编码色。
