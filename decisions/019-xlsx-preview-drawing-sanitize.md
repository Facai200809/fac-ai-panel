# 019-xlsx-preview-drawing-sanitize

- 状态：Accepted
- 日期：2026-10-27

## 背景与问题

Excel 产物预览沿用 ADR-012 的 jit-viewer 链路，其内嵌 `@vue-office/excel` 使用 ExcelJS 4.4.0 解析 xlsx。部分真实文件预览时报 `Cannot read properties of undefined (reading 'anchors')`。

定位结论：

- ExcelJS 的 `DrawingXform` 只认根标签为 `xdr:wsDr` 的 drawing 部件；默认命名空间 `<wsDr xmlns="...">`、图表 userShapes `<c:userShapes>` 等写法会被解析成 `undefined`；
- 随后 reconcile 阶段无空值保护地读取 `drawing.anchors`，直接抛 TypeError；
- 验证：真实含图表报表 xlsx（4 个 `xl/drawings/*.xml` 全部为默认命名空间写法）稳定复现，清洗后可正常解析。

上游 exceljs issue #2591 已确认，修复 PR #3051（跳过不可解析 drawing + 空值保护）尚未合并发版；jit-viewer 1.5.0 为最新版且仍内置 ExcelJS 4.4.0，升级不可行。

## 决策

1. **Excel 预览前做一次 drawing 清洗**：解包 xlsx（`fflate`），把 `xl/drawings/*.xml` 中根标签不是 `xdr:wsDr` 的部件替换为最小合法空 drawing，再重新打包交给 jit-viewer。
2. **保留 rels 与 worksheet 引用**：不删除 relationship 或 `<drawing>` 元素，避免制造悬挂引用触发新的 `Target of undefined`。
3. **失败即降级**：解包失败 / 无需改动时原样返回原 Blob；渲染仍失败时把 `reading 'anchors'` 映射为「该表格包含预览引擎暂不支持的图形对象，请下载后查看」，不暴露原始异常。

### 备选方案对比

| 方案 | 优点 | 缺点 | 是否采纳 |
|------|------|------|----------|
| 预览前清洗 drawing 部件 | 纯前端、保留合法图片/图形、确定性修复 | 新增 `fflate` 依赖；每次 Excel 预览多一次解包/打包 | ✅ |
| 失败后重试清洗 | 正常文件零开销 | 状态机更复杂，且要先黑屏一次 | ❌ |
| patch-package 改 jit-viewer 打包产物 | 不动业务链路 | 改 11MB 混淆 bundle，升级即失效 | ❌ |
| 等上游修复 | 零成本 | PR 未合并、无发版时间 | ❌ |
| 换掉 Excel 渲染引擎 | 根治 | 改动大、保真度回退 | ❌ |

## 理由

1. 清洗只改「ExcelJS 本来也解析不了」的部件，合法 drawing 字节不变，无功能回退。
2. 替换为空 drawing 而非删除关系，规避 ExcelJS 对悬挂 rel 的另一处空指针。
3. 依赖 `fflate` 体积小，且只进 jit-viewer 懒加载 chunk，不影响首屏。

## 正面后果

- 含图表/默认命名空间 drawing 的 xlsx 可正常预览（图表本体仍在 `xl/charts`，不受影响）。
- 真正无法渲染时给出可行动提示，用户知道可下载查看。

## 负面后果与缓解

- 负面点：清洗会丢弃非标准 drawing 内的图形锚点信息（该文件本来也渲染不出来）→ 缓解：仅替换无法解析的部分，合法部件不动。
- 负面点：大文件重新压缩有 CPU 开销 → 缓解：无非法部件时不重新打包，直接返回原 Blob。
- 负面点：上游修复后此兼容层可能冗余 → 缓解：模块内注释标注 exceljs#2591 / PR #3051，升级 jit-viewer 后重新评估删除。

## 修订记录

| 日期 | 变更摘要 |
|------|----------|
| 2026-10-27 | 初次建档 |
