# 步骤 02：apis 新增 upload / setEnabled / setVisibility

> 文件：`src/apis/skill.ts`
> 依赖：[01-schemas](./01-schemas.md)

---

## 目标

在 `skillApi` 上新增三个接口方法：`upload`（`POST /skill/upload`，multipart/FormData）、`setEnabled`（`PUT /skill/{id}/enable|disable`）、`setVisibility`（`PATCH /skill/{id}/visibility`）。沿用 `apis/base.ts` 的 axios 实例与错误规范化，后端裸返回。

---

## 模块结构

```
src/apis/skill.ts      [改造]
├── SKILL_PATHS          （既有）+ upload / enable / disable / visibility 路径
├── SkillListParams      （既有，不动）
└── skillApi
    ├── list             （既有，不动）
    ├── getById          （既有，不动）
    ├── remove           （既有，不动）
    ├── upload           [新增] POST /skill/upload（multipart）
    ├── setEnabled       [新增] PUT /skill/{id}/enable|disable
    └── setVisibility    [新增] PATCH /skill/{id}/visibility
```

---

## 核心定义

```ts
// src/apis/skill.ts（伪代码）

// SKILL_PATHS 扩展
const SKILL_PATHS = {
  list: '/skill/list',
  one: (id: string) => `/skill/${id}`,
  upload: '/skill/upload',
  enable: (id: string) => `/skill/${id}/enable`,
  disable: (id: string) => `/skill/${id}/disable`,
  visibility: (id: string) => `/skill/${id}/visibility`,
} as const;

// skillApi 新增方法
upload(files: File[], description?: string): Promise<UploadSkillResponse> {
  // 构造 FormData：files 逐项 append('files', file)；description 存在时 append('description', description)
  // axios 对 FormData 自动设置 multipart/form-data 边界
  // POST SKILL_PATHS.upload → r.data
}

setEnabled(id: string, enabled: boolean): Promise<SkillApiDTO> {
  // enabled ? PUT SKILL_PATHS.enable(id) : PUT SKILL_PATHS.disable(id) → r.data
}

setVisibility(id: string, visible: SkillVisibility): Promise<SkillApiDTO> {
  // PATCH SKILL_PATHS.visibility(id)，body { visible }
  // → r.data
}
```

同时更新文件头部注释：原「openapi 无 create/enable/disable 端点，故不提供」→ 改为「除 list/get/remove 外，openapi 另提供 upload / enable / disable / visibility，用于全生命周期管理（ADR-013）」。

---

## 调用关系

```
pages ──> services/skill ──> apis/skill ──> apis/base(http) ──> 后端
                              │
                              └── import type { UploadSkillResponse } 来自 01-schemas
```

---

## 设计要点

1. **multipart 用原生 `FormData` + axios**：项目无现成上传封装，`FormData` 是浏览器标准、零新依赖；axios 对 FormData 自动设置 `multipart/form-data` 与 boundary，无需手动指定 `Content-Type`（手动设置反而可能丢失 boundary，故不设 header）。
2. **`enable`/`disable` 统一为 `setEnabled(id, enabled)`**：一个布尔入参即可消解两个端点，避免调用侧散落 `if/else` 拼路径；后端 URL 语义仍保持原始 REST 端点。
3. **files 为 `File[]`、description 可选**：对齐 openapi `/skill/upload`（`files` 可多个 + 可选 `description`）；分割参数而非包成对象，调用更直白、便于单测 mock（断言 append 次数/字段）。
4. **`setVisibility` body 键名 `visible`**：openapi `VisibilityRequest.visible` 为必填；用 snake_case 直连，不做映射（ADR-003）。