# 步骤 1：schemas/agent-management.ts

> 文件：`src/schemas/agent-management.ts`
> 依赖：无（仅引用同为叶子的 `schemas/common` 取 `PaginatedResult` 类型可选）

---

## 目标

定义 agent 管理的纯类型契约：`AgentApiDTO`（响应）、`CreateAgentRequest` / `UpdateAgentRequest`（请求体）。对齐 openapi `components.schemas`（`AgentMeta` / `CreateAgentRequest` / `UpdateAgentRequest`）。

---

## 模块结构

```
src/
└── schemas/
    └── agent-management.ts   [新增] agent 管理领域类型（纯叶子，只放 interface/type，无函数无副作用）
```

---

## 核心定义

```ts
// Agent 管理的纯类型契约：AgentApiDTO / CreateAgentRequest / UpdateAgentRequest。
// 叶子模块：只放类型，不 import 任何业务上层，无逻辑无副作用。
// 决策依据：ADR-009 §2、docs/external/openapi.yaml（components.schemas）。
//
// 命名说明：文件名为 agent-management.ts 而非 agent.ts——后者已被 AG-UI 传输表面契约
// （两段式通道，映射到 spec/f-ai-chat.md）占用，管理层类型独立成叶子文件避免命名/契约冲突。

export interface AgentApiDTO {
  /** agent ID（openapi int64 序列化为 string，对齐项目既有雪花 ID 约定） */
  id: string;
  /** 租户 ID（number，openapi int64，仅展示） */
  tenant_id: number;
  /** 个人 owner（number，openapi int64；0 = 平台虚拟用户） */
  owner_user_id: number;
  /** agent 名（同租户 + 同 owner 下唯一） */
  name: string;
  /** 描述 */
  description: string;
  /** custom_system_prompt（指导主体段，注入完整 system_prompt 最末段） */
  system_prompt: string;
  /** provider/model */
  model: string;
  /** 预算：轮次上限（0 = 无限制） */
  max_turns: number;
  /** 预算：成本上限美元（0 = 无限制） */
  max_cost_usd: number;
  /** 是否启用（启停经 update.enabled 提交，无独立 enable/disable 端点） */
  enabled: boolean;
}

/** 创建 agent 定义请求体（openapi CreateAgentRequest：name/description/system_prompt/model 必填） */
export interface CreateAgentRequest {
  name: string;
  description: string;
  system_prompt: string;
  model: string;
  /** 可选：轮次上限默认 0 = 无限制 */
  max_turns?: number;
  /** 可选：成本上限美元默认 0 = 无限制 */
  max_cost_usd?: number;
}

/** 更新 agent 定义请求体（openapi UpdateAgentRequest：全字段可选，更新传入的非空字段） */
export interface UpdateAgentRequest {
  /** 可选（null 表示不更新） */
  description?: string | null;
  /** 启停唯一入口（无独立 enable/disable 端点） */
  enabled?: boolean | null;
  max_cost_usd?: number | null;
  max_turns?: number | null;
  model?: string | null;
  name?: string | null;
  system_prompt?: string | null;
}
```

---

## 调用关系

```
schemas/agent-management.ts（叶子，零依赖）
   no import 任何业务模块（可 import type { PaginatedResult } from './common'，本步骤可不导入）
```

---

## 设计要点

1. **叶子零依赖**：`schemas/agent-management.ts` 只放类型，不 import 任何业务上层，符合 `coding-rule.md` 叶子红线与 `ARCHITECTURE.md` Layer 0。
2. **文件独立为 `agent-management.ts` 而非 `agent.ts`**：`src/schemas/agent.ts` 已被 AG-UI 传输表面契约（两段式通道，ADR-006）占用并映射到 `spec/f-ai-chat.md`；管理层类型独立成叶子文件，避免命名冲突与契约映射串扰（详见步骤 5 的 spec_mapping）。
3. **ID / 租户 owner 用 string/number 分工**：`id` 用 `string`（openapi 虽声明 int64，但项目既有 DTO 一律十进制雪花字符串，路径 `/agent/{id}` 也是 string 形态）；`tenant_id` / `owner_user_id` / `max_turns` / `max_cost_usd` 保持 number（ADR-011 理由#4 / ADR-009 §2）。
4. **`description` 在 DTO 为非空字符串**：openapi `AgentMeta.description` required 且 type string；创建时表单必填，与 `system_prompt` / `model` 一并 required，避免页面临时收窄。
5. **`enabled` 在 DTO 为必填 boolean、请求体为可选可空**：list/detail 总是返回，故 DTO 必填；update 语义是「全字段可选」，故请求体可空以表达「不更新」。
6. **字段全 snake_case 直连后端**：遵守 ADR-003，不做 snake↔camel 映射。
```