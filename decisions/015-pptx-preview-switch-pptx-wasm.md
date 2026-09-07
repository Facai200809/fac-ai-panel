# 015-pptx-preview-switch-pptx-wasm

- 状态：Accepted

- 日期：2026-09-07

## 背景与问题

ADR-012 决策 1 采用 jit-viewer 作为统一产物预览引擎，其中 PPTX 由 jit-viewer 内嵌的 `@vue-office/pptx`（底层为源码不开放的 `pptx-preview`）解析渲染。实测部分 PPTX（如「三角形的面积-五年级数学课件.pptx」）预览为**全黑画面**：

- DOM 证据：`.pptx-preview-wrapper` 背景 `rgb(0,0,0)`、`innerHTML` 长度 0、`slideCount=0`，无任何报错（解析器静默失败）；
- 同一文件通过预览面板「下载」得到的是完整正常的 PPTX —— 文件字节与前端拉取链路均无问题，问题定位在解析器对部分 PPTX 结构解析产出 0 张幻灯片。

上游调查（jitOffice/jit-viewer-sdk）：

- issue [#30](https://github.com/jitOffice/jit-viewer-sdk/issues/30)（"pptx 文件无法预览"，黑屏）、[#21](https://github.com/jitOffice/jit-viewer-sdk/issues/21) 均为 open 且官方零回复；
- 无修复 PR，官方仓库最后一次提交 2026-04-17（v1.5.0，即当前锁定版本），近半年无更新 —— 等上游修复不可行。

约束：后端不参与任何渲染与格式转换（用户明确要求），须纯前端解决。

## 决策

1. **PPTX 类型改走 pptx-wasm**（`pptx-wasm`，MIT，Rust→WASM 纯前端解析渲染到 canvas，零 JS 依赖），在 `ArtifactPreview` 组件内按文件扩展名分发：

   - `.pptx` → `pptx-wasm/react` 的 `PresentationViewer`（支持 Blob 入参、fit=contain、键盘/翻页、resize 重绘）；
   - 其余类型（docx/xlsx/pdf/md/html/json/csv/txt/ofd/dxf/图片/音视频）维持 jit-viewer 不动。

2. **保留统一入口**：`ArtifactPreview` 对外接口（blob/filename/loading/error）不变，Layout 挂载的 SideSheet 数据链路（ADR-012 决策 3/4）不变，仅内部渲染引擎按类型分派。

### 备选方案对比

| 方案 | 优点 | 缺点 | 是否采纳 |
| --- | --- | --- | --- |
| 后端 LibreOffice 转 PDF 后预览 | 可靠、覆盖广 | 需后端参与格式转换，违反用户约束 | ❌ |
| 继续用 jit-viewer 等上游修复 | 零改动 | 上游近半年无维护、issue 无回应，不可期 | ❌ |
| pptx-preview（501351981）独立接入 | 与 vue-office 同源 | 源码不开放（npm 免费/源码付费），正是黑屏根源 | ❌ |
| **pptx-wasm** | MIT、零依赖、保真度最佳（官方对比表结构差异 1.23%，jit-viewer 底层 pptx-preview 为 33.19%）、纯前端 | 项目较新（2026 发布） | ✅ |

## 理由

1. **纯前端、后端零参与**：满足用户硬约束，文件仍走 JWT fetch → Blob → 预览链路。
2. **针对 PPTX 单点替换**：其余类型继续用已验证的 jit-viewer，改动面最小、回归风险低。
3. **pptx-wasm 保真度与维护性**：官方 benchmark 中结构保真度全场最佳；MIT 许可、零运行时依赖，替换成本低，未来某类型再出问题可继续单点替换。

## 正面后果

- PPTX 预览恢复正常（canvas 渲染，实测 3 页课件样例会 + 翻页正常）。
- 其余类型预览行为不变，无回归。

## 负面后果与缓解

- pptx-wasm 较新、社区小 → 缓解：MIT 开源、零依赖，若不可用可整体回退 jit-viewer（黑屏为已知降级，可接受）或换其他 PPTX 解析器（pptx-react-renderer 等）。

## 修订记录

| 日期 | 变更摘要 |
| --- | --- |
| 2026-09-07 | 初次建档（Accepted）：PPTX 类型从 jit-viewer 切换为 pptx-wasm，按扩展名在 ArtifactPreview 内分发，其余类型维持 jit-viewer |
