# 步骤 06：pages —— Layout 挂 SideSheet + 预览数据 hook + chat 页接线

> 文件：`src/pages/layout/index.tsx`（修改）、`src/pages/layout/use-artifact-preview.ts`（新建）、`src/pages/chat/index.tsx`（修改）
> 依赖：[步骤 02](./02-apis-media.md)、[步骤 03](./03-stores-preview-state.md)、[步骤 04](./04-components-artifact-preview.md)、[步骤 05](./05-components-fai-chat-click.md)

---

## 目标

- 新建 `pages/layout/use-artifact-preview.ts`：读 store（选中路径 / 会话 / 显隐）+ auth token，拉取产物 `Blob`，产出 `{ blob, filename, loading, error }`。
- Layout 挂载 Semi **SideSheet**（`visible` / `width="95%"` / `placement="right"`），内部渲染 `ArtifactPreview`。
- chat 页两处产物入口（对话区 `FAiChat.onArtifactClick` + 右栏 `ArtifactCardItem.onClick`）接到 `openArtifactPreview`。

---

## 模块结构

```
src/pages/
├── layout/
│   ├── index.tsx                ← 修改：挂载 SideSheet + 消费 hook
│   └── use-artifact-preview.ts  ← 新建：预览数据拉取 hook（依赖 apis/media + stores）
└── chat/
    └── index.tsx                ← 修改：openArtifactPreview 接线两处入口
```

---

## 核心定义

### 1. `src/pages/layout/use-artifact-preview.ts`（新建）

```ts
// pages/layout/use-artifact-preview.ts
// 产物预览数据拉取 hook：store 状态（路径/会话/显隐）+ auth token → Blob + 三态。
// 归属 pages 层（可依赖 apis/media + stores）；f-artifact-preview 组件保持纯展示。
import { useEffect, useMemo, useState } from 'react';
import { useChatStore } from '@/stores/chat';
import { useAuthStore } from '@/stores/auth';
import { fetchArtifactBlob } from '@/apis/media';

interface ArtifactPreviewData {
  blob: Blob | null;
  /** 展示文件名（path 末段，供 jit-viewer 类型识别） */
  filename: string;
  loading: boolean;
  error: string | null;
}

/** 从 workspace 相对路径推导展示文件名（取末段，含后缀） */
function deriveFilename(path: string): string {
  return path.split('/').pop() ?? path;
}

function useArtifactPreview(): ArtifactPreviewData {
  const path = useChatStore((s) => s.selectedArtifactPath);
  const show = useChatStore((s) => s.showArtifactPreview);
  const conversationId = useChatStore((s) => s.activeConversationId);
  const token = useAuthStore((s) => s.token);

  const [data, setData] = useState<ArtifactPreviewData>({ blob: null, filename: '', loading: false, error: null });

  const ready = show && !!path && !!conversationId && !!token;

  useEffect(() => {
    if (!ready) {
      // 关闭 / 未选中 / 无会话 / 无 token → 复位（blob 置空，下次打开重拉）
      setData({ blob: null, filename: '', loading: false, error: null });
      return;
    }
    let cancelled = false;
    setData((d) => ({ ...d, loading: true, error: null }));
    const filename = deriveFilename(path!);
    void fetchArtifactBlob(conversationId!, path!, token!)
      .then((blob) => {
        if (cancelled) return;
        setData({ blob, filename, loading: false, error: null });
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setData({ blob: null, filename, loading: false, error: e instanceof Error ? e.message : '产物加载失败' });
      });
    return () => { cancelled = true; };
  }, [ready, path, conversationId, token, show]);

  return useMemo(() => data, [data]);
}

export default useArtifactPreview;
```

### 2. `src/pages/layout/index.tsx`（增量）

```tsx
import { SideSheet, Spin } from '@douyinfe/semi-ui';
import ArtifactPreview from '@/components/f-artifact-preview';
import { useChatStore } from '@/stores/chat';
import useArtifactPreview from './use-artifact-preview';

const LayoutPage: React.FC = () => {
  // ...现有 sider / content 逻辑
  const showArtifactPreview = useChatStore((s) => s.showArtifactPreview);
  const closeArtifactPreview = useChatStore((s) => s.closeArtifactPreview);
  const { blob, filename, loading, error } = useArtifactPreview();

  return (
    <div className={styles.container}>
      {/* ...sider + right/content 现有结构 */}
      {/* 产物预览：全局 Layout 挂载，95% 宽从右侧滑出（ADR-012 决策 2/3） */}
      <SideSheet
        visible={showArtifactPreview}
        onClose={closeArtifactPreview}
        placement="right"
        width="95%"
        maskClosable
        title={filename || '产物预览'}
      >
        <div style={{ height: '100%' }}>
          <ArtifactPreview blob={blob} filename={filename} loading={loading} error={error} />
        </div>
      </SideSheet>
    </div>
  );
};
```

### 3. `src/pages/chat/index.tsx`（增量）

```tsx
// 打开产物预览：仅在存在真实会话时允许（media URL 需 conversation_id）
const openArtifactPreview = useCallback((artifact: Artifact) => {
  const id = useChatStore.getState().activeConversationId;
  if (!id) return;
  useChatStore.getState().openArtifactPreview(artifact.path);
}, []);

// ① 对话区：FAiChat 增加 onArtifactClick
<FAiChat
  // ...现有 props
  onArtifactClick={openArtifactPreview}
/>

// ② 右栏产物列表：ArtifactCardItem 增加 onClick
<ArtifactCardItem artifact={item} index={index} onClick={openArtifactPreview} />
```

---

## 调用关系

```
pages/chat/index.tsx
   │  openArtifactPreview(artifact) ──→ chat store.openArtifactPreview(path)
   ├─ FAiChat(onArtifactClick) ──→ 对话区卡片点击
   └─ ArtifactCardItem(onClick) ──→ 右栏卡片点击

pages/layout/index.tsx
   ├─ useChatStore(selectedArtifactPath / showArtifactPreview / activeConversationId)
   ├─ useAuthStore(token)
   │        │
   │        ▼
   │  useArtifactPreview ── fetchArtifactBlob(cid, path, token) → Blob
   │        │
   │        ▼
   └─ SideSheet(visible=showArtifactPreview, width="95%", placement="right")
              └─ ArtifactPreview(blob, filename, loading, error)
```

---

## 设计要点

1. **数据拉取归 pages 层 hook**：fetch 需要 `apis/media` + `stores`（auth/chat），components 红线不允许；故 hook 放 `pages/layout/`，`f-artifact-preview` 保持纯展示。hook 可在组件测试中独立验证。
2. **`ready` 四条件闸门**：显隐 + 路径 + 会话 + token 四者齐备才拉取；任一缺失即复位 `blob=null`。这样关闭 SideSheet 时数据复位，重开同一路径会重新拉取（副作用：重复请求，但保证数据新鲜且实现简单，接受）。
3. **`path` 不变不重建**：effect 依赖含 `path` 而非 `show` 的布尔态——`closeArtifactPreview` 只改显隐不改路径；若按 `show` 重建会重复拉取。`show` 变化仅触发复位分支，仍引用同一 `path`。
4. **401 由 fetchArtifactBlob 兜底**：token 失效时 hook 拿到抛错 → error 态展示「登录已失效」，同时 media api 已清态跳登录页（步骤 02），行为与 axios 通道一致。
5. **SideSheet 用 Semi 原生**：`visible`（Semi v2 属性，非 `open`）、`width="95%"`、`placement="right"`、`maskClosable`（点遮罩关闭，符合「详情页」轻交互）；标题用文件名。Semi 组件 API 以 `@douyinfe/semi-ui@^2.102.0` 实际类型为准，编写时可用 Semi MCP 核实（domain-extra-rule §3）。
6. **草稿态点击产物不打开**：产物只存在于真实会话，但防御性加 `activeConversationId` 校验（草稿态无会话 → 忽略点击），避免构造非法 media URL。
