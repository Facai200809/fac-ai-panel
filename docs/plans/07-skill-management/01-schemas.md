# 步骤 1：schemas/skill.ts

> 文件：`src/schemas/skill.ts`
> 依赖：无（仅引用同为叶子的 `schemas/common` 取 `PaginatedResult` 类型可选）

---

## 目标

定义 skill 管理的纯类型契约：`SkillApiDTO`（响应）、来源/信任枚举。对齐 openapi `components.schemas`（`SkillApiDTO`）。

---

## 模块结构

```
src/
└── schemas/
    └── skill.ts      [新增] skill 领域类型（纯叶子，只放 interface/type，无函数无副作用）
```

---

## 核心定义

```ts
// Skill API 响应 DTO（对齐 openapi SkillApiDTO）。
// openapi 将 id 声明为 integer/int64，但项目既有约定统一定义为 string
// （雪花 ID 十进制字符串，后端序列化为 string），此处沿用以免精度/类型混用（ADR-008 理由#4）。
export interface SkillApiDTO {
  /** skill ID（int64 序列化为 string，对齐项目既有约定） */
  id: string;
  /** skill 名称 */
  name: string;
  /** 描述（可空） */
  description: string | null;
  /** 来源（如文件系统导入路径标识） */
  source: SkillSource;
  /** 信任级别 */
  trust: SkillTrust;
  /** 是否启用（仅后端返回的只读状态，无启停接口，见 ADR-008 §1） */
  enabled: boolean;
  /** 版本号 */
  version: string;
  /** 作者 */
  author: string;
  /** 创建时间戳 */
  created_at: number;
  /** 更新时间戳 */
  updated_at: number;
}

/** skill 来源（openapi SkillApiDTO.source；以字符串起步，避免过度建模枚举值集合） */
export type SkillSource = string;
/** 信任级别（openapi SkillApiDTO.trust；以字符串起步） */
export type SkillTrust = string;
```

---

## 调用关系

```
schemas/skill.ts（叶子，零依赖）
   no import 什么业务模块（可 import type { PaginatedResult } from './common'，可选）
```

---

## 设计要点

1. **叶子零依赖**：`schemas/skill.ts` 只放类型，不 import 任何业务上层，符合 `coding-rule.md` 叶子红线与 `ARCHITECTURE.md` Layer 0。
2. **ID 用 `string` 而非 `number`**：openapi `SkillApiDTO.id` 虽为 `int64`，但路径参数 `/skill/{id}` 是 string 形态；项目既有 conversation/message/mcp 一律用十进制字符串，统一保持 string 避免页面做类型转换（ADR-008 理由#4）。
3. **无 `CreateSkillRequest`**：openapi 无 create 端点（skill 由文件系统导入，插入点不在 API），故不定义请求类型——避免出现与后端不一致的假交互（ADR-008 理由#3）。
4. **`source` / `trust` 用 `type = string` 起步**：openapi 未给可取枚举值集合，前置 TS 字面量联合会与后端扩展冲突；以 string 起步，页面按已知值渲染、未知值回退默认。
5. **字段全 snake_case 直连后端**：遵守 ADR-003，不做 snake↔camel 映射。