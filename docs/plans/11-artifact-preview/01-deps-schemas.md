# 步骤 01：依赖引入 + schemas 确认

> 文件：`package.json`、`src/schemas/chat.ts`（无改动，仅确认）
> 依赖：无

---

## 目标

安装 `jit-viewer` 依赖，确认 `schemas/chat.ts` 的 `Artifact` 类型已满足预览需求（无新增类型），作为后续步骤的基座。

---

## 模块结构

```
package.json          ← 新增 dependencies: "jit-viewer": "^1.5.0"
src/schemas/chat.ts   ← 确认现有 Artifact 类型（不改动）
```

---

## 核心定义

### 1. 依赖安装

```bash
npm install jit-viewer@^1.5.0
```

### 2. 复用现有类型（无需新增）

```ts
// src/schemas/chat.ts（已存在，直接复用）
interface Artifact {
  /** workspace 相对路径（下载/展示用，如 "data.json"） */
  path: string;
  /** 文件扩展名（去点小写，如 "json"；无扩展名为空串） */
  suffix?: string;
  /** 文件大小智能单位字符串（如 "50B" / "32K" / "64M"） */
  size?: string;
}
```

> 预览所需信息 = `path`（拉取 + 展示文件名）+ 可选的 `suffix`（兜底类型识别），现有 `Artifact` 已覆盖，**不新增 schemas 类型**。

### 3. jit-viewer 对外 API（后续步骤使用，锁定契约）

```ts
import { createViewer, type ViewerInstance } from 'jit-viewer';
import 'jit-viewer/style.css';

const viewer: ViewerInstance = createViewer({
  target: containerRef.current,        // 挂载容器 HTMLElement
  file: blob,                          // Blob | ArrayBuffer | string(URL) | File
  filename: 'data.json',               // 供按后缀识别类型（Blob 无可靠 MIME）
  theme: 'light',                      // 'light' | 'dark'
  toolbar: true,                       // 内置缩放/旋转/分页/下载工具栏
  width: '100%',                       // 容器宽度
  height: '100%',                      // 容器高度
  onError: (error: Error) => void,     // 渲染失败回调
});
await viewer.mount();                  // 挂载
viewer.destroy();                      // 销毁（组件卸载时调用）
```

---

## 调用关系

```
package.json ── jit-viewer@^1.5.0（SDK 自身依赖全部打包，无需额外安装）
schemas/chat.ts ← 纯叶子，无改动
```

---

## 设计要点

1. **版本锁定 `^1.5.0`**：jit-viewer 迭代快（2026 年 4 月 1.5.0 重写 PDF 引擎为 pdfjs-dist、离线 worker），用 `^` 允许补丁升级，major 升级走公告（ADR-012 负面后果缓解）。
2. **不加新 schemas 类型**：预览数据链路是「路径 → 二进制 Blob → 渲染」，无新增 DTO 需求；store 状态只是两个标量字段，不构成领域类型。
3. **`filename` 必须显式传**：jit-viewer 对 Blob 无法可靠判断类型，靠 `filename` 后缀 dispatch；故预览拉取时须从 `path` 推导出文件名（取末段）。
