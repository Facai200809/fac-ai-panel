# 步骤 05：components/f-ai-chat —— 产物卡片点击回调 onArtifactClick

> 文件：`src/components/f-ai-chat/types.ts`（修改）、`src/components/f-ai-chat/index.tsx`（修改）、`src/components/f-ai-chat/renderers/artifact-renderer.tsx`（修改）
> 依赖：[步骤 01](./01-deps-schemas.md)

---

## 目标

打通「对话区产物卡片 → 全局预览」的点击链路：`FAiChatProps` 增加 `onArtifactClick`，经默认 artifact renderer 注入 `ArtifactRenderer`，卡片 `onClick` 触发回调。**回调经 props 注入而非组件直连 store**（components 不依赖 stores 红线）。

---

## 模块结构

```
src/components/f-ai-chat/
├── types.ts                          ← 修改：ArtifactRenderProps + FAiChatProps 增加 onArtifactClick
├── index.tsx                         ← 修改：默认 artifact renderer 闭包注入 onArtifactClick
└── renderers/artifact-renderer.tsx   ← 修改：ArtifactCardItem / ArtifactRenderer 透传 onClick
```

---

## 核心定义

### 1. `src/components/f-ai-chat/types.ts`（增量）

```ts
/** 产物渲染 props */
interface ArtifactRenderProps {
  /** 产物条目列表（同 batch 聚合；元素 {path,suffix,size}） */
  artifacts: Artifact[];
  /** 点击产物卡片回调（pages 注入，打开全局预览；可选） */
  onArtifactClick?: (artifact: Artifact) => void;
}

// FAiChatProps 新增（放在「渲染覆盖」区）：
interface FAiChatProps {
  // ...
  /** 产物卡片点击回调（pages 注入，打开全局 SideSheet 预览；默认无） */
  onArtifactClick?: (artifact: Artifact) => void;
}
```

### 2. `src/components/f-ai-chat/renderers/artifact-renderer.tsx`（增量）

```tsx
interface ArtifactCardItemProps {
  artifact: Artifact;
  index: number;
  /** 点击卡片回调（pages 注入，打开全局预览） */
  onClick?: (artifact: Artifact) => void;
}

const ArtifactCardItem: React.FC<ArtifactCardItemProps> = ({ artifact, index, onClick }) => {
  return renderArtifactCard(artifact, index, onClick);
};

/** 卡片主体：增加 onClick（无回调时保持原样式，cursor 不变） */
const renderArtifactCard = (item: Artifact, i: number, onClick?: (a: Artifact) => void) => {
  // ...现有 icon/title/size 逻辑不变
  return (
    <div
      key={`artifact-${i}`}
      style={boxStyle}            // cursor: onClick ? 'pointer' : 'default'
      onClick={onClick ? () => onClick(item) : undefined}
    >
      {/* ...现有内容不变 */}
    </div>
  );
};

interface ArtifactRendererProps {
  artifacts: Artifact[];
  /** 透传卡片点击回调 */
  onArtifactClick?: (artifact: Artifact) => void;
}

const ArtifactRenderer: React.FC<ArtifactRendererProps> = ({ artifacts, onArtifactClick }) => {
  // ...
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, 350px)', gap: 8 }}>
      {items.map((item, i) => (
        <div key={`artifact-${i}`} onClick={onArtifactClick ? () => onArtifactClick(item) : undefined}>
          {/* 复用原卡片渲染（或在 renderArtifactCard 内直接挂 onClick） */}
        </div>
      ))}
    </div>
  );
};
```

### 3. `src/components/f-ai-chat/index.tsx`（增量）

```tsx
// DEFAULT_RENDERERS.artifact 默认项改为按实例闭包注入 onArtifactClick：
const mergedRenderers = useMemo(
  () => ({
    ...DEFAULT_RENDERERS,
    artifact:
      renderers?.artifact ??
      ((props: ArtifactRenderProps) => (
        <ArtifactRenderer {...props} onArtifactClick={onArtifactClick} />
      )),
    ...renderers,   // 用户自定义 artifact renderer 仍优先（覆盖上方默认）
  }),
  [renderers, onArtifactClick],
);
```

> 说明：`buildContentItemRenderer` 现有调用 `renderers.artifact!({ artifacts })` **不改**——`onArtifactClick` 由默认 renderer 的闭包捕获注入，用户自定义 renderer 自行决定是否处理。

---

## 调用关系

```
pages/chat（FAiChat onArtifactClick=openArtifactPreview）
        │
        ▼
FAiChat ── mergedRenderers.artifact（默认闭包注入 onArtifactClick）
        │
        ▼
ArtifactRenderer(onArtifactClick)
        │
        ▼
ArtifactCardItem(onClick) ── 点击卡片 → onArtifactClick(artifact)
```

---

## 设计要点

1. **回调经 props 注入（红线合规）**：components 不 import stores，故 `onArtifactClick` 从 `FAiChatProps` 进、一路 props 下传到卡片；pages 负责接到 chat store（步骤 06）。这也让组件保持可复用、可单测。
2. **默认 renderer 改为实例级闭包**：原 `DEFAULT_RENDERERS` 是模块级常量，无法携带按实例注入的 `onArtifactClick`；在 `mergedRenderers` 的 `useMemo` 内就地构造默认 artifact renderer，`renderers?.artifact` 用户覆盖仍优先（`...renderers` 后置展开保持原语义）。
3. **`buildContentItemRenderer` 不改**：它只传 `{ artifacts }`，onClick 由默认 renderer 闭包持有；用户自定义 renderer 场景由用户自己处理点击，契约上 `onArtifactClick` 仅是 FAiChat 级 props。
4. **无回调保持非可点样式**：`cursor: onClick ? 'pointer' : 'default'`，避免无回调时误引导用户（如测试 / 其他复用场景）。
