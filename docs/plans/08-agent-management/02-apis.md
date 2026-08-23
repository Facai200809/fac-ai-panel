# 步骤 2：apis/agent.ts

> 文件：`src/apis/agent.ts`
> 依赖：[步骤 1](./01-schemas.md)（`AgentApiDTO` / `CreateAgentRequest` / `UpdateAgentRequest`）、`schemas/common`（`PaginatedResult`）

---

## 目标

声明 agent 的接口路径与函数签名：分页列表、查单条、新增、编辑、删除。经 axios、后端裸返回。**不含绑定/解绑**（openapi 无「已绑定查询」端点，见 ADR-009）。

---

## 模块结构

```
src/
└── apis/
    └── agent.ts      [新增] agent 接口路径声明（依赖 schemas/agent-management + schemas/common + ./base）
```

---

## 核心定义

```ts
// Agent 接口路径声明：分页列表 / 查单条 / 新增 / 编辑 / 删除。经 axios，后端裸返回。
// 决策依据：ADR-009 §2、docs/external/openapi.yaml。
// 不含 mcp/skill 装配绑定/解绑（openapi 无「已绑定查询」端点，见 ADR-009 范围界定）。
import type { AgentApiDTO, CreateAgentRequest, UpdateAgentRequest } from '@/schemas/agent-management';
import type { PaginatedResult } from '@/schemas/common';
import { http } from './base';

const AGENT_PATHS = {
  list: '/agent/list',
  create: '/agent/create',
  one: (id: string) => `/agent/${id}`,
} as const;

/** 列表查询参数（openapi GET /agent/list） */
interface AgentListParams {
  /** 页码（从 1 开始，与项目既有约定一致） */
  page?: number;
  /** 每页数量 */
  per_page?: number;
}

const agentApi = {
  /**
   * 分页查询 agent 列表（openapi GET /agent/list）。
   * 数据边界防御：items 非数组时降级为空数组（对齐 mcp.ts / skill.ts 模式）。
   */
  list(params?: AgentListParams): Promise<PaginatedResult<AgentApiDTO>> {
    // GET /agent/list → { items 非数组降级 [], total/page/per_page ?? 0 }
  },

  /** 查询单个 agent 详情（openapi GET /agent/{id}，返回 AgentMeta） */
  getById(id: string): Promise<AgentApiDTO> {},

  /** 创建 agent 定义（openapi POST /agent/create，返回新建 AgentMeta） */
  create(payload: CreateAgentRequest): Promise<AgentApiDTO> {},

  /** 更新 agent 定义（openapi PUT /agent/{id}，全字段可选；enabled 为唯一启停入口） */
  update(id: string, payload: UpdateAgentRequest): Promise<AgentApiDTO> {},

  /** 删除 agent 定义（openapi DELETE /agent/{id}：软删，返回被删对象） */
  remove(id: string): Promise<AgentApiDTO> {},
};

export { agentApi, AGENT_PATHS };
export type { AgentListParams };
```

---

## 调用关系

```
schemas/agent-management.ts   schemas/common.ts
           │                       │
           ▼                       ▼
          apis/agent.ts ─────► http（apis/base.ts：base URL / JWT / 401 / 错误规范化）
```

---

## 设计要点

1. **暴露完整 CRUD（list/getById/create/update/remove）**：忠实镜像 openapi agent 端点——与 skill 不同，agent 有 `POST /agent/create` 与 `PUT /agent/{id}`，故提供 create/update（ADR-009 理由#1）。
2. **不含绑定/解绑**：`PUT/DELETE /agent/{id}/mcp/{server_id}` 与 `/skill/{skill_id}` 是装配动作，openapi 无「已绑定查询」端点、无独立 enable/disable 端点，本期不做（ADR-009 §1）。
3. **分页守卫**：`list()` 对返回 `items` 做 `Array.isArray` 防御，非数组降级空数组、缺省字段 `?? 0`——对齐 mcp.ts / skill.ts 既有防御模式（ADR-007/008）。
4. **错误统一走拦截器**：不在此 try-catch 网络错误，`4xx/5xx` 由 `apis/base.ts` 规范化为 `Error` 上抛（ADR-003 / coding-rule §3）。
5. **字段 snake_case 直连**：`CreateAgentRequest`/`UpdateAgentRequest` 结构直接对齐后端，不做映射（ADR-003）。
```