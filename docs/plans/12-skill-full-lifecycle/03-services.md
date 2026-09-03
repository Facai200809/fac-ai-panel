# 步骤 03：services 透传新增方法

> 文件：`src/services/skill.ts`
> 依赖：[02-apis](./02-apis.md)

---

## 目标

在 `skillService` 上透传 `upload` / `setEnabled` / `setVisibility`，保持无状态、不持有任何内部逻辑，仅供 pages 层作为唯一调用面（架构红线：pages 禁止直接依赖 apis）。

---

## 模块结构

```
src/services/skill.ts      [改造]
├── skillService
│   ├── list               （既有，不动）
│   ├── getById            （既有，不动）
│   ├── remove             （既有，不动）
│   ├── upload             [新增] → skillApi.upload
│   ├── setEnabled         [新增] → skillApi.setEnabled
│   └── setVisibility      [新增] → skillApi.setVisibility
```

---

## 核心定义

```ts
// src/services/skill.ts（伪代码）

/** 上传技能（multipart FormData；透传） */
upload(files: File[], description?: string): Promise<UploadSkillResponse> {
  return skillApi.upload(files, description);
}

/** 启用/停用技能（透传 enable/disable 二端点） */
setEnabled(id: string, enabled: boolean): Promise<SkillApiDTO> {
  return skillApi.setEnabled(id, enabled);
}

/** 设置技能可见性（private | tenant | global） */
setVisibility(id: string, visible: SkillVisibility): Promise<SkillApiDTO> {
  return skillApi.setVisibility(id, visible);
}
```

import 新增 `UploadSkillResponse`（`pmport type` from `@/schemas/skill`）。

---

## 调用关系

```
pages/skill ──> skillService.upload/setEnabled/setVisibility ──> skillApi.* ──> apis/base
```

---

## 设计要点

1. **严格透传、不加编排逻辑**：与既有 `list/getById/remove` 一致，services 层只转发不转换，避免与 apis 层的 URL/dust 职责重复；后续若有「先校验后上传」等编排再加。
2. **错误不在此层捕获**：HTTP 错误由 `apis/base.ts` 拦截器规范化，`throw new Error` 上抛，pages 统一 `Toast.error` 展示（ADR-003 约定）。
3. **保持无状态**：不缓存、不读写 localStorage，便于 mock 单测（对齐既有 `skill-service.test.ts` 对 `list` 的断言方式）。