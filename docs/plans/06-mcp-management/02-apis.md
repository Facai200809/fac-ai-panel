# 步骤 2：apis/mcp.ts

> 文件：`src/apis/mcp.ts`
> 依赖：[步骤 1](./01-schemas.md)（`McpApiDTO` / `CreateMcpRequest` / `PaginatedResult`）

---

## 目标

声明 MCP server 管理的接口路径与函数签名：create（注册，连接测试 + 加密落库）、list（分页）、getById、remove。经 axios，后端裸返回。

---

## 模块结构

```
src/
└── apis/
    └── mcp.ts      [新增] MCP 接口路径声明 + 四个 API 函数
```

---

## 核心定义

```ts
// MCP 接口路径声明：注册 / 分页列表 / 查单条 / 删除。经 axios，后端裸返回。
// 决策依据：ADR-007 §2、ADR-003。
import type { McpApiDTO, CreateMcpRequest } from '@/schemas/mcp';
import type { PaginatedResult } from '@/schemas/common';
import { http } from './base';

const MCP_PATHS = {
  create: '/mcp/create',
  list: '/mcp/list',
  one: (id: string) => `/mcp/${id}`,
} as const;

/** 列表查询参数（openapi GET /mcp/list：page / per_page） */
interface McpListParams {
  /** 页码（从 1 开始，与项目既有 conversation/message 约定一致；openapi minimum 0 但后端实际按 1 基） */
  page?: number;
  /** 每页数量 */
  per_page?: number;
}

const mcpApi = {
  /**
   * 注册 MCP server（openapi POST /mcp/create：连接测试 + 加密落库）。
   * 失败（连接不通 / 认证失败）由拦截器规范化为 Error 上抛，绝不假成功。
   */
  create(data: CreateMcpRequest): Promise<McpApiDTO> {
    return http.post<McpApiDTO>(MCP_PATHS.create, data).then((r) => r.data);
  },

  /**
   * 分页查询 MCP server 列表（openapi GET /mcp/list）。
   * 数据边界防御：items 非数组时降级为空数组，避免脏数据崩溃（对齐 message.ts 既有模式）。
   */
  list(params?: McpListParams): Promise<PaginatedResult<McpApiDTO>> {
    return http
      .get<PaginatedResult<McpApiDTO>>(MCP_PATHS.list, { params })
      .then((r) => {
        const data = r.data;
        return {
          items: Array.isArray(data?.items) ? data.items : [],
          total: data?.total ?? 0,
          page: data?.page ?? 0,
          per_page: data?.per_page ?? 0,
          total_pages: data?.total_pages ?? 0,
        };
      });
  },

  /** 查询单条 MCP server 详情 */
  getById(id: string): Promise<McpApiDTO> {
    return http.get<McpApiDTO>(MCP_PATHS.one(id)).then((r) => r.data);
  },

  /** 删除 MCP server（openapi DELETE /mcp/{id}，返回被删对象） */
  remove(id: string): Promise<McpApiDTO> {
    return http.delete<McpApiDTO>(MCP_PATHS.one(id)).then((r) => r.data);
  },
};

export { mcpApi, MCP_PATHS };
export type { McpListParams };
```

---

## 调用关系

```
pages ——(禁，架构红线，见 services)——
services/mcp.ts ──► apis/mcp.ts ──► schemas/mcp, schemas/common, apis/base.ts(http)
```

---

## 设计要点

1. **pages 不直接依赖本文件**：`coding-rule.md` 红线规定 `pages → apis` 非法，故 apis/mcp 仅被 `services/mcp` 消费（见步骤 3）。这补足了 ADR-007 决策 §2「schemas+apis+pages」未提架构合规的中间层。
2. **复用 `http`（base.ts）**：JWT 注入、401 登出、HTTP 错误规范化全部在 `apis/base.ts` 统一处理，本文件不重复 try-catch。
3. **`list` 沿用 `PaginatedResult` 守卫**：与 `apis/message.ts` 完全一致（items 非数组降级），保证脏数据不崩溃——复用既有成熟分页防御模式，不造轮子。
4. **create 不假成功**：注册即连接测试，失败上抛；页面把后端错误信息直接展示（ADR-007 理由#4）。
5. **路径硬编码收敛在 `MCP_PATHS`**：与 message/conversation 一致，路径集中管理，禁止散落字符串。