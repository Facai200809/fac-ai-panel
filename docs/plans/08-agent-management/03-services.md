# 步骤 3：services/agent.ts

> 文件：`src/services/agent.ts`
> 依赖：[步骤 2](./02-apis.md)（`agentApi`）、[步骤 1](./01-schemas.md)（类型）、`schemas/common`（`PaginatedResult`）

---

## 目标

提供 agent 业务编排层：透传 `apis/agent` 到页面。service 不持有状态、不读写 localStorage（持久化归 store），保持无状态 / 可单测（对齐 `services/mcp.ts` / `services/skill.ts`）。

---

## 模块结构

```
src/
└── services/
    └── agent.ts      [新增] agent 业务编排（依赖 apis/agent + schemas/agent-management + schemas/common）
```

---

## 核心定义

```ts
// Agent 业务编排：透传 apis/agent。service 不持有状态、不读写 localStorage（持久化归 store），
// 保持无状态 / 可单测（对齐 services/mcp.ts / services/skill.ts）。决策依据：ADR-009 §2。
import type { AgentApiDTO, CreateAgentRequest, UpdateAgentRequest } from '@/schemas/agent-management';
import type { PaginatedResult } from '@/schemas/common';
import { agentApi } from '@/apis/agent';
import type { AgentListParams } from '@/apis/agent';

const agentService = {
  /** 分页查询列表 */
  list(params?: AgentListParams): Promise<PaginatedResult<AgentApiDTO>> {
    return agentApi.list(params);
  },

  /** 查询单个详情 */
  getById(id: string): Promise<AgentApiDTO> {
    return agentApi.getById(id);
  },

  /** 创建 agent 定义 */
  create(payload: CreateAgentRequest): Promise<AgentApiDTO> {
    return agentApi.create(payload);
  },

  /** 编辑（全字段可选；enabled 为唯一启停入口） */
  update(id: string, payload: UpdateAgentRequest): Promise<AgentApiDTO> {
    return agentApi.update(id, payload);
  },

  /** 删除 agent 定义（软删） */
  remove(id: string): Promise<AgentApiDTO> {
    return agentApi.remove(id);
  },
};

export { agentService };
```

---

## 调用关系

```
pages ──► services/agent.ts ──► apis/agent.ts ──► http（base.ts）
               │
               └──（类型）schemas/agent-management.ts
```

---

## 设计要点

1. **透传不加工**：agent 为纯 CRUD 直连后端，无转换/拼装，service 只做方法签名转发，保持可单测（对齐 skill/mcp service 模式）。
2. **页面只依赖 `agentService`**：pages 不直接依赖 apis，遵守架构红线（`ARCHITECTURE.md` Layer 4 → Layer 2 合法依赖；pages 不得 import apis）。
3. **无状态**：不持有 state、不写 localStorage，持久化归 store（agent 页本期不引入 store，数据在页面内部 state 管理，对齐 skill/mcp 页）。
```