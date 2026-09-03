# 步骤 07：测试 + spec 契约同步 + 验收

> 文件：`src/test/unit/media-api.test.ts`（新建）、`src/test/unit/chat-store.test.ts`（扩展）、`src/test/component/f-artifact-preview/artifact-preview.test.tsx`（新建）、`src/test/component/f-ai-chat/artifact-renderer.test.tsx`（新建）、`src/test/component/layout/layout-sidesheet.test.tsx`（新建）、`spec/f-ai-chat.md`（同步，经 /facai-contract）
> 依赖：[步骤 01](./01-deps-schemas.md) 至 [步骤 06](./06-pages-layout-sidesheet.md)

---

## 目标

补齐产物预览功能测试，同步 `spec/f-ai-chat.md` 行为契约（新增 `onArtifactClick` 契约项），最终以 `npx tsc -b && npx vitest run` 验收。

---

## 模块结构

```
src/test/
├── unit/
│   ├── media-api.test.ts                  ← 新建：fetchArtifactBlob（URL/鉴权/错误）
│   └── chat-store.test.ts                 ← 扩展：open/close + 会话切换重置
├── component/
│   ├── f-artifact-preview/
│   │   └── artifact-preview.test.tsx      ← 新建：三态渲染 + viewer 挂载/销毁（mock jit-viewer）
│   ├── f-ai-chat/
│   │   └── artifact-renderer.test.tsx     ← 新建：卡片点击触发 onArtifactClick
│   └── layout/
│       └── layout-sidesheet.test.tsx      ← 新建：SideSheet 显隐联动 store（mock hook + router）
spec/
└── f-ai-chat.md                           ← 修改：FAiChatProps 增 onArtifactClick 契约
```

---

## 核心定义（测试用例）

### 1. `src/test/unit/media-api.test.ts`

```ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fetchArtifactBlob } from '@/apis/media';

describe('fetchArtifactBlob', () => {
  beforeEach(() => vi.stubGlobal('fetch', vi.fn()));
  afterEach(() => vi.unstubAllGlobals());

  it('应带 Bearer token 请求 /api/media/{cid}/{path} 并返回 Blob', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
    vi.stubGlobal('fetch', fetchMock);

    const blob = await fetchArtifactBlob('123', 'sub/数据.json', 'tok');

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/media/123/sub/%E6%95%B0%E6%8D%AE.json',
      { headers: { Authorization: 'Bearer tok' } },
    );
    expect(blob).toBeInstanceOf(Blob);
  });

  it('当 path 含嵌套目录时应按段编码保留 /', async () => {
    // 断言 URL 形如 /api/media/1/a/b.csv（"a/b.csv" 的 "/" 未被 encode）
  });

  it('当响应非 2xx 时应抛出错误（401 触发清态跳登录）', async () => {
    // mock 401 响应 → 断言 localStorage 清除 + window.location 跳转 + throw
    // mock 500 响应 → 断言 throw '产物下载失败（500）'
  });
});
```

### 2. `src/test/unit/chat-store.test.ts`（扩展）

```ts
it('openArtifactPreview 应同时置路径与显隐', () => {
  useChatStore.getState().openArtifactPreview('a.csv');
  expect(useChatStore.getState().selectedArtifactPath).toBe('a.csv');
  expect(useChatStore.getState().showArtifactPreview).toBe(true);
});

it('closeArtifactPreview 应关闭显隐但保留路径', () => {
  useChatStore.getState().openArtifactPreview('a.csv');
  useChatStore.getState().closeArtifactPreview();
  expect(useChatStore.getState().showArtifactPreview).toBe(false);
  expect(useChatStore.getState().selectedArtifactPath).toBe('a.csv');
});

it('selectConversation / createConversation 应重置预览状态', () => {
  // open 后调用 selectConversation（mock service）→ 断言 selectedArtifactPath=null、show=false
});
```

### 3. `src/test/component/f-artifact-preview/artifact-preview.test.tsx`

```tsx
// mock 'jit-viewer'：createViewer → { mount: vi.fn(), destroy: vi.fn() }
it('blob 就绪时应调用 createViewer 并传入 file/filename，卸载时 destroy', () => {
  render(<ArtifactPreview blob={new Blob()} filename="a.docx" loading={false} error={null} />);
  expect(createViewer).toHaveBeenCalledWith(expect.objectContaining({ filename: 'a.docx' }));
  unmount();
  expect(destroy).toHaveBeenCalled();
});

it('loading 时应渲染 Spin 提示', () => {
  // render loading=true → 断言查询到加载文案
});

it('error 时应渲染错误提示而非 viewer', () => {
  // render error='产物加载失败' → 断言查询到错误文本，createViewer 未被调用
});

it('blob 为 null 时应渲染空（返回 null）', () => { /* ... */ });
```

### 4. `src/test/component/f-ai-chat/artifact-renderer.test.tsx`

```tsx
it('点击产物卡片应触发 onArtifactClick 并携带该 artifact', () => {
  const onClick = vi.fn();
  render(<ArtifactRenderer artifacts={[{ path: 'a.csv' }]} onArtifactClick={onClick} />);
  fireEvent.click(screen.getByText('a'));
  expect(onClick).toHaveBeenCalledWith({ path: 'a.csv' });
});
```

### 5. `src/test/component/layout/layout-sidesheet.test.tsx`

```tsx
// MemoryRouter 包裹 LayoutPage，mock useArtifactPreview 返回固定数据；
// 直接 set 全局 store 状态（useChatStore.setState({ showArtifactPreview: true, ... })）
it('showArtifactPreview=true 时 SideSheet 打开并渲染 ArtifactPreview', () => { /* ... */ });
it('点遮罩关闭后 store.showArtifactPreview 应为 false', () => { /* ... */ });
```

---

## spec 契约同步（/facai-contract 执行）

`spec/f-ai-chat.md` 需新增 / 修订：

- `FAiChatProps` 表新增一行：`onArtifactClick?: (artifact: Artifact) => void` ——「产物卡片点击回调，pages 注入打开全局预览；默认无」。
- 渲染契约段补充：默认 `artifact` renderer 会携带 `onArtifactClick` 到卡片；用户自定义 artifact renderer 时自行处理点击。

> 同步后运行 `/facai-contract` 校验 spec 与代码一致。

---

## 验收

```bash
npm install                     # 步骤 01 已装 jit-viewer
npx tsc -b                      # 类型编译全绿
npx vitest run                  # 全部单测 / 组件测试通过
python .agents/skills/facai-selfcheck/scripts/selfcheck.py --fast   # 自检（依赖方向 / 测试归口 / 契约同步）
```

验收通过标准：

- [ ] `tsc -b` 无类型错误（新增 props / hook / media api 类型闭合）
- [ ] 全部新增测试 + 既有测试通过（无回归）
- [ ] 自检无依赖方向红线（components 未 import stores/apis）、测试归口正确
- [ ] `spec/f-ai-chat.md` 契约已同步并通过 facai-contract 校验

---

## 设计要点

1. **mock 原则**：apis 层用 `vi.stubGlobal('fetch')`（media 走原生 fetch，不 mock axios）；jit-viewer 用 `vi.mock('jit-viewer')` 替换命令式 SDK；store 测试复用现有 `chat-store.test.ts` 的 mock service 模式。
2. **契约先文档后代码**：`onArtifactClick` 是 FAiChat 对外契约变更，必须同步 `spec/f-ai-chat.md`（facai-contract 红线：契约与代码不同步会触发自检 WARN）。
3. **Layout 测试聚焦 store 联动**：Layout 依赖 router（`useNavigate` / `Outlet`），用 `MemoryRouter` 包裹；预览拉取逻辑已抽到 hook，可 mock hook 专注 SideSheet 显隐与 store 状态联动，避免 UI 测试耦合真实 fetch。
