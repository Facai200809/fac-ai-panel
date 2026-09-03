# 步骤 03：stores/chat —— 产物预览全局状态

> 文件：`src/stores/chat.ts`（修改）
> 依赖：[步骤 01](./01-deps-schemas.md)（可与 02 / 04 / 05 并行）

---

## 目标

在 chat store 新增产物预览状态：`selectedArtifactPath`（当前选中产物路径，可空）+ `showArtifactPreview`（SideSheet 显隐）+ `openArtifactPreview` / `closeArtifactPreview` 动作；会话切换 / 新建草稿 / 删除当前会话时重置预览，避免残留过期产物（ADR-012 负面后果缓解）。

---

## 模块结构

```
src/stores/
└── chat.ts   ← 修改：interface ChatState 增字段/动作 + 三个重置点
```

---

## 核心定义

```ts
// src/stores/chat.ts（增量）
interface ChatState {
  // ...现有状态（conversations / activeConversationId / chatKey / messages ...）

  /** 当前选中产物路径（null = 未选中）；驱动 SideSheet 内容 */
  selectedArtifactPath: string | null;
  /** 产物预览 SideSheet 是否显示 */
  showArtifactPreview: boolean;

  /** 打开产物预览：选中路径 + 显示 SideSheet */
  openArtifactPreview: (path: string) => void;
  /** 关闭产物预览：仅置显隐 false（保留路径，便于重开定位） */
  closeArtifactPreview: () => void;
}
```

```ts
// 初始值
selectedArtifactPath: null,
showArtifactPreview: false,

// 动作
openArtifactPreview(path) {
  set({ selectedArtifactPath: path, showArtifactPreview: true });
},
closeArtifactPreview() {
  set({ showArtifactPreview: false });
},
```

```ts
// 会话切换 / 新建草稿 / 删除当前会话时重置预览（三处）
// 1. selectConversation 内：
set({ activeConversationId: id, chatKey: id, messages: [], loadingMessages: true,
      selectedArtifactPath: null, showArtifactPreview: false });

// 2. createConversation 内：
set({ activeConversationId: null, chatKey: null, messages: [], loadingMessages: false,
      selectedArtifactPath: null, showArtifactPreview: false });

// 3. deleteConversation 内（删除的是当前会话时）：
set({ conversations: next, selectedArtifactPath: null, showArtifactPreview: false });
```

---

## 调用关系

```
pages/chat（两处产物卡片）── openArtifactPreview(path)
pages/layout（SideSheet 关闭按钮 / mask）── closeArtifactPreview()
pages/layout ── 读 selectedArtifactPath / showArtifactPreview / activeConversationId
会话切换 / 新建草稿 / 删除当前会话 ── 自动重置（防止跨会话残留）
```

---

## 设计要点

1. **单一 store 承载**：ADR-012 决策 3 明确状态归 chat store（与现有会话状态同源，SideSheet 常驻 Layout 才能读到）；不新建 preview store——它只是 chat 领域下的一小撮 UI 状态，避免过度拆分。
2. **两个状态标量而非一个对象**：`selectedArtifactPath`（内容）与 `showArtifactPreview`（显隐）分离，契合 ADR「一组变量」表述；`closeArtifactPreview` 只关显隐、保留路径，重开同一产物可免重拉（fetch 由 path 驱动，path 不变则不重复请求，见步骤 06 hook 的依赖设计）。
3. **重置点收敛到「会话身份变化」**：预览的 `conversation_id` 来自 `activeConversationId`，会话一切换旧路径即失效；在 `selectConversation` / `createConversation`（回草稿）/ `deleteConversation`（删当前）三处统一重置。登出场景：base.ts 401 全页跳登录 → store 随页面重载自然清空，无需额外处理。
4. **store 不碰 UI / 不碰 fetch**：store 只记录「选了什么 / 显不显示」，拉取二进制由 pages 层 hook 负责（步骤 06），保持层间职责清晰。
