# 步骤 01：schemas 类型扩展

> 文件：`src/schemas/skill.ts`
> 依赖：无（纯叶子）

---

## 目标

在既有 `SkillApiDTO` 基础上，为 skill 全生命周期新增两个纯类型：`SkillVisibility`（可见性枚举，openapi `Visibility`）与 `UploadSkillResponse`（上传响应，openapi `UploadSkillResponse`）。不引入任何业务依赖、无逻辑无副作用。

---

## 模块结构

```
src/schemas/skill.ts      [改造]
├── SkillSource            （既有，不动）
├── SkillTrust             （既有，不动）
├── SkillApiDTO            （既有，不动；enabled 注释从「无启停接口，见 ADR-008」改为「对应 enable/disable 启停，见 ADR-013」）
├── SkillVisibility        [新增] 'private' | 'tenant' | 'global'
└── UploadSkillResponse     [新增] name / description / file_count
```

---

## 核心定义

```ts
// src/schemas/skill.ts（伪代码，编码按此签名实现）

/** skill 可见性（openapi Visibility：private | tenant | global；skill 允许 global，mcp 不允许） */
export type SkillVisibility = 'private' | 'tenant' | 'global';

/**
 * Skill 上传响应（openapi UploadSkillResponse）。
 * description 按 openapi 声明为 string（required）；若实测后端返回 null 需在一处守卫收窄。
 */
export interface UploadSkillResponse {
  name: string;
  description: string;
  file_count: number;
}
```

另需**修订既有字段注释**（不改类型）：`SkillApiDTO.enabled` 的注释原文「仅后端返回的只读状态，无启停接口，见 ADR-008」→ 更新为「后端返回的启用状态，对应 PUT /skill/{id}/enable|disable 启停，见 ADR-013」。

---

## 调用关系

```
schemas/skill.ts (叶子)  ── 无上层依赖，仅被 apis/services/pages import 取类型
```

---

## 设计要点

1. **`SkillVisibility` 用字面量联合而非 `string`**：openapi 对 `Visibility` 显式约束 enum（`private | tenant | global`），且页面用于 `Select` options 与 PATCH body，需要确定值域——不同于 `SkillTrust` / `SkillSource`（后端未约束、以 `string` 起步）。字面量联合既约束编译期取值，又与 openapi 一致。
2. **options 常量不上提到 schemas**：coding-rule 规定 `schemas/` 只放 `interface`/`type`/`enum`；可见性下拉的 `[{label, value}]` 数组属运行时数据，放页面层 `05-page-enable-visibility.md` 的本地常量，不污染叶子模块。
3. **`UploadSkillResponse.description` 按 openapi 用 `string`**：openapi required 且未标 null；与 `SkillApiDTO.description`（`string | null`）不同属——以 openapi 为准，降低上传后展示的空值分支。若实现期发现后端返回 null 再收窄（记录在 06 验证结论）。