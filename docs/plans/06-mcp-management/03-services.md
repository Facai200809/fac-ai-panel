# 步骤 3：services/mcp.ts

> 文件：`src/services/mcp.ts`
> 依赖：[步骤 2](./02-apis.md)（`mcpApi`）、[步骤 1](./01-schemas.md)（类型）

---

## 目标

提供 MCP 管理业务的编排层 `mcpService`：透传 apis，保持无状态 / 可单测。作为 pages 的合法调用面（pages 不直接依赖 apis）。

---

## 模块结构

```
src/
└── services/
    └── mcp.ts      [新增] MCP 业务编排（对齐 services/auth.ts 无状态透传模式）
```

---

## 核心定义

```ts
// MCP 业务编排：透传 apis/mcp。service 不持有状态、不读写 localStorage，
// 保持无状态 / 可单测（对齐 services/auth.ts）。决策依据：ADR-007 §2。
import type { McpApiDTO, CreateMcpRequest } from '@/schemas/mcp';
import type { PaginatedResult } from '@/schemas/common';
import { mcpApi } from '@/apis/mcp';
import type { McpListParams } from '@/apis/mcp';

const mcpService = {
  /** 注册 MCP server（连接测试 + 加密落库）。失败上抛，不假成功。 */
  create(data: CreateMcpRequest): Promise<McpApiDTO> {
    return mcpApi.create(data);
  },

  /** 分页查询列表（page 默认给首屏首页） */
  list(params?: McpListParams): Promise<PaginatedResult<McpApiDTO>> {
    return mcpApi.list(params);
  },

  /** 查询单条详情 */
  getById(id: string): Promise<McpApiDTO> {
    return mcpApi.getById(id);
  },

  /** 删除 MCP server */
  remove(id: string): Promise<McpApiDTO> {
    return mcpApi.remove(id);
  },
};

export { mcpService };
```

---

## 调用关系

```
pages/mcp ──► services/mcp.ts ──► apis/mcp.ts ──► schemas(/basehttp)
```

---

## 设计要点

1. **onnxD us需要 service 层**：虽然本服务是纯透传，但 `pages` 禁止直接 `import apis`（`ARCHITECTURE.md` 白名单 + `coding-rule.md` 红线）。service 层是 pages 的唯一合法 apis 调用面，缺了它页面无法合规访问数据。这也是对 ADR-007 决策 §2 的架构合规补充。
2. **无状态透传**：与 `services/auth.ts` 一致——不持有状态、不读写 localStorage，职责单一（编排 apis），使 service 可单测、可 mock。
3. **错误不重复处理**：网络 / HTTP 错误已由 `apis/base.ts` 拦截器规范化上抛，service 不做 try-catch，直接上抛给页面。
4. **类型透传完整**：入参与返回显式引用 `schemas` 中类型（`coding-rule.md` §4：API 参数与返回显式标注，禁内联匿名结构）。