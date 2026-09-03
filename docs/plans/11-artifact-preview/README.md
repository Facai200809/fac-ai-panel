# 实现计划：产物文件预览（jit-viewer + SideSheet）

## 目标

依据 ADR-012，为产物文件（artifact）提供统一预览：点击对话区 / 右侧产物列表的产物卡片，从右侧滑出 **95% 宽 SideSheet** 详情页，内部用 **jit-viewer** 渲染 docx / xlsx / xls / pptx / ppt / pdf / csv / md / txt / html / json 等产物内容。显隐与内容由 chat store 全局单一驱动，SideSheet 常驻 Layout。

**验证命令**：`npx tsc -b && npx vitest run`

## 决策依据

- [ADR-012 产物文件预览（jit-viewer + SideSheet）](../../decisions/012-artifact-preview-jitviewer-sidesheet.md)

- [spec/f-ai-chat.md 封装组件契约](../../spec/f-ai-chat.md)（本计划将新增 `onArtifactClick` 契约，需 facai-contract 同步）

- [spec/chat.md 行为契约](../../spec/chat.md)

- 编码规则 `coding-rule.md`（依赖方向 / import / 命名）+ 领域规则 `domain-extra-rule.md`（Semi-UI 优先）

## 现状与范围

**已实现（不在本计划范围）**：

```
src/schemas/chat.ts        ← Artifact 类型已存在（{path,suffix?,size?}）
src/components/f-icon/     ← 产物后缀图标已存在
src/components/f-ai-chat/renderers/artifact-renderer.tsx ← 卡片渲染已存在（无点击交互）
src/pages/layout/index.tsx ← 布局壳已存在（未挂 SideSheet）
```

**本计划覆盖（新增 / 修改）**：

```
package.json                          ← 新增 jit-viewer 依赖
src/apis/media.ts                     ← 新增：带 JWT fetch 产物二进制（Blob）
src/stores/chat.ts                    ← 修改：预览显隐/内容状态 + 会话切换重置
src/components/f-artifact-preview/    ← 新增：jit-viewer 纯展示包装组件
src/components/f-ai-chat/types.ts     ← 修改：ArtifactRenderProps + FAiChatProps 增加 onArtifactClick
src/components/f-ai-chat/index.tsx    ← 修改：默认 artifact renderer 注入 onArtifactClick
src/components/f-ai-chat/renderers/artifact-renderer.tsx ← 修改：卡片点击回调
src/pages/layout/index.tsx            ← 修改：挂载 SideSheet（95% 宽）
src/pages/layout/use-artifact-preview.ts ← 新增：预览数据拉取 hook（fetch blob）
src/pages/chat/index.tsx              ← 修改：两处产物入口接线 onArtifactClick
```

## 架构总览

最终文件结构与职责（全部落在合法依赖方向内）：

```
src/
├── apis/
│   └── media.ts                       ← fetchArtifactBlob(cid, path, token): Promise<Blob>（Layer 1，依赖 schemas）
├── components/
│   ├── f-artifact-preview/
│   │   └── index.tsx                  ← ArtifactPreview：纯展示，包装 jit-viewer（Layer 1，依赖 schemas + jit-viewer）
│   └── f-ai-chat/
│       ├── types.ts                   ← ArtifactRenderProps / FAiChatProps 增加 onArtifactClick
│       ├── index.tsx                  ← 默认 artifact renderer 注入 onArtifactClick
│       └── renderers/artifact-renderer.tsx ← 卡片 onClick 回调透传
├── stores/
│   └── chat.ts                        ← selectedArtifactPath / showArtifactPreview + open/close + 切换重置
└── pages/
    ├── layout/
    │   ├── index.tsx                  ← SideSheet 挂载点（读 store + 注入 hook 结果）
    │   └── use-artifact-preview.ts    ← 预览数据拉取 hook（依赖 apis/media，Layer 4）
    └── chat/index.tsx                 ← 对话区 FAiChat + 右栏卡片接线 onArtifactClick
```

依赖方向（全部合法）：

```
apis/media.ts                    ← schemas（引用 conversation 常量？无——纯函数）+ 全局 fetch
components/f-artifact-preview    ← jit-viewer, schemas（仅 Blob / 原生类型）
components/f-ai-chat/*           ← schemas（Artifact）, Semi-UI
stores/chat.ts                   ← services/chat, schemas/chat
pages/layout/                    ← components/f-artifact-preview, components/f-ai-chat, apis/media, stores/chat, stores/auth, Semi-UI
pages/chat/                      ← components/f-ai-chat, stores/chat, schemas/chat
```

> 注意：**components 不依赖 stores / apis**（红线）。因此
>
> 1. 产物点击回调经 props 注入（FAiChatProps.onArtifactClick / ArtifactCardItem.onClick），由 pages 接线到 chat store；
> 2. 二进制拉取逻辑放 `pages/layout/use-artifact-preview.ts`（pages 可依赖 apis），`f-artifact-preview` 只收 blob 做纯展示。

## 步骤索引

| 步骤 | 文件                                                                       | 内容摘要                                                                            | 依赖             |
| -- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------- | -------------- |
| 01 | [01-deps-schemas.md](./01-deps-schemas.md)                               | 安装 `jit-viewer@^1.5.0`；确认复用 `schemas/chat.Artifact`（无新增类型）                      | 无              |
| 02 | [02-apis-media.md](./02-apis-media.md)                                   | `apis/media.ts`：带 JWT fetch 产物二进制 → Blob，错误规范化 + 401 处理                         | 01             |
| 03 | [03-stores-preview-state.md](./03-stores-preview-state.md)               | chat store：`selectedArtifactPath` / `showArtifactPreview` + open/close + 会话切换重置 | 01             |
| 04 | [04-components-artifact-preview.md](./04-components-artifact-preview.md) | `f-artifact-preview`：createViewer 挂载/销毁 + loading/error/空态                      | 01             |
| 05 | [05-components-fai-chat-click.md](./05-components-fai-chat-click.md)     | `onArtifactClick` 契约：types / FAiChat 注入 / ArtifactRenderer 卡片点击                 | 01             |
| 06 | [06-pages-layout-sidesheet.md](./06-pages-layout-sidesheet.md)           | Layout 挂 SideSheet（95% 宽右滑）+ use-artifact-preview hook + pages/chat 两处入口接线      | 02, 03, 04, 05 |
| 07 | [07-tests-contract-verify.md](./07-tests-contract-verify.md)             | 测试（media api / store / preview / click）+ spec 契约同步 + tsc/vitest 验收              | 01–06          |

## 依赖关系图

```
        ┌──────────────────────┐
        │ 01 deps + schemas    │ ← jit-viewer 依赖、确认 Artifact 类型
        └──────────┬───────────┘
        ┌──────────┴───────────┐
        ▼                      ▼
┌─────────────────┐   ┌──────────────────┐
│ 02 apis/media   │   │ 04 f-artifact-preview │
│  (fetch Blob)   │   │  (jit-viewer 包装)     │
└────────┬────────┘   └────────┬─────────┘
         │                     │
         │   ┌─────────────────┴────────┐
         │   │ 05 f-ai-chat onArtifactClick │ ← 03 仅依赖 01，可与 02/04/05 并行
         │   └────────────┬─────────────┘
         │                │
         ▼                ▼
┌───────────────────────────────┐
│ 06 pages/layout SideSheet     │ ← 汇聚点：store + hook + SideSheet + 接线
│    + pages/chat 入口接线        │
└───────────────────────────────┘
               ▼
┌───────────────────────────────┐
│ 07 tests + spec 契约 + 验收     │
└───────────────────────────────┘
```

> 步骤 03（store 状态）仅依赖 01，可与 02 / 04 / 05 并行开发；06 汇聚 02–05；07 依赖全部。

## 关键设计决策（贯穿全链路）

1. **数据链路**：前端带 JWT `fetch('/api/media/{conversation_id}/{path}')` → `res.arrayBuffer()` → `new Blob([buffer])` → 传入 jit-viewer。media URL 用 `API_BASE_URL`（`apis/base.ts` 导出）拼接，path 按段 `encodeURIComponent`（保留嵌套目录 `/`）。
2. **fetch 不经 axios**：产物是二进制且仅需取 ArrayBuffer，用原生 `fetch` + `Authorization: Bearer <token>`，不入 axios 实例（axios 用于 RESTful JSON）。
3. **组件不碰 store / apis（红线）**：

   - 产物点击回调经 props 注入：`FAiChatProps.onArtifactClick` → 默认 artifact renderer → `ArtifactCardItem.onClick`；pages 把回调接到 chat store。

   - 二进制拉取归 `pages/layout/use-artifact-preview.ts`；`f-artifact-preview` 只收 `{ blob, filename, loading, error }` 纯展示。
4. **jit-viewer 命令式集成**：`createViewer({ target, file: blob, filename, theme:'light', toolbar, width:'100%', height:'100%', onError })` + `mount()` / `destroy()`，包一层 `useEffect` + `useRef`。`filename` 从 path 取末段，供 jit-viewer 按后缀识别类型（Blob 无可靠 MIME）。
5. **状态单一驱动 + 会话切换重置**：`openArtifactPreview(path)` 置 `selectedArtifactPath + showArtifactPreview`；`closeArtifactPreview()` 置显隐 false。会话切换 / 新建草稿 / 删除当前会话时重置预览状态，避免 SideSheet 残留过期产物（ADR-012 负面后果缓解）。
6. **Semi-UI 优先**：SideSheet 用 Semi 原生组件（`visible` / `width="95%"` / `placement="right"` / `maskClosable`），loading 用 `Spin`，错误用 `Empty` / `Typography`。

## 约定（继承自 coding-rule.md / domain-extra-rule.md）

- **依赖方向**：严格按白名单；components 只依赖 schemas + Semi-UI + jit-viewer。

- **import 风格**：跨模块用 `@/`；同模块内用 `./`；纯类型用 `import type`。

- **错误处理**：apis 抛 `new Error`；禁止 `as any` / `@ts-ignore`；fetch 层 401 处理与 `apis/base.ts` 对齐。

- **命名**：类型 `PascalCase`；函数/变量 `camelCase`；组件目录 `f-` 前缀 + kebab-case 文件。

- **Semi-UI 优先**：Semi SideSheet / Spin / Empty；样式用设计 token（`var(--semi-color-*)`）。

- **测试归口**：测试放 `src/test/`（unit / component），业务源码不散落测试。

- **注释语言**：中文。

## 版本基线

- `jit-viewer@^1.5.0`（`createViewer` / `ViewerInstance`，`import 'jit-viewer/style.css'`）

- `@douyinfe/semi-ui@^2.102.0`（`SideSheet` / `Spin` / `Empty`，SideSheet 用 `visible` prop）

