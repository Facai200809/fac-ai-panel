# 步骤 1：schemas/mcp.ts

> 文件：`src/schemas/mcp.ts`
> 依赖：无（仅引用同为叶子的 `schemas/common` 取 `PaginatedResult` 类型可选）

---

## 目标

定义 MCP server 管理的纯类型契约：`McpApiDTO`（响应）、`CreateMcpRequest`（注册请求）、传输/认证/状态枚举。对齐 openapi `components.schemas`。

---

## 模块结构

```
src/
└── schemas/
    └── mcp.ts      [新增] MCP 领域类型（纯叶子，只放 interface/type/enum，无函数无副作用）
```

---

## 核心定义

```ts
// MCP server API 响应 DTO（对齐 openapi McpApiDTO）。
// 注意：不含 auth_secret 密文——创建时提交密钥，回显永不带密钥（后端安全契约，ADR-007 理由#3）。
export interface McpApiDTO {
  /** MCP server ID（雪花 ID，十进制字符串；int64 序列化为 string，对齐 ADR-015） */
  id: string;
  /** server 名称 */
  name: string;
  /** 描述（可空） */
  description: string | null;
  /** 连接端点 */
  endpoint: string;
  /** 传输方式 */
  transport: McpTransport;
  /** 认证类型 */
  auth_type: McpAuthType | null;
  /** 是否启用 */
  enabled: boolean;
  /** 状态 */
  status: McpStatus;
  /** 最近一次同步错误信息（可空） */
  last_error: string | null;
  /** 最近一次同步时间戳（可空） */
  last_synced_at: number | null;
  /** 创建时间戳 */
  created_at: number;
  /** 更新时间戳 */
  updated_at: number;
}

// MCP server 注册请求（对齐 openapi CreateMcpRequest：name / endpoint 必填，其余可空）
export interface CreateMcpRequest {
  /** server 名称（必填） */
  name: string;
  /** 连接端点（必填） */
  endpoint: string;
  /** 描述（可空） */
  description?: string | null;
  /** 认证类型（可空） */
  auth_type?: string | null;
  /** 认证密钥密文（可空；仅创建时提交，回显不含） */
  auth_secret?: string | null;
}

/** 传输方式（openapi McpApiDTO.transport；以字符串起步，避免过度建模枚举值集合） */
export type McpTransport = string;
/** 认证类型（openapi McpApiDTO.auth_type；可空） */
export type McpAuthType = string;
/** 状态（openapi McpApiDTO.status；页面据此渲染标签） */
export type McpStatus = string;
```

---

## 调用关系

```
schemas/mcp.ts（叶子，零依赖）
   no import 什么都不引（或 import type { PaginatedResult } from './common'，可选）
```

---

## 设计要点

1. **叶子零依赖**：`schemas/mcp.ts` 只放类型，不 import 任何业务上层，符合 `coding-rule.md` 叶子红线与 `ARCHITECTURE.md` Layer 0。
2. **ID 用 `string` 而非 `number`**：openapi `McpApiDTO.id` 虽为 `int64`，但路径参数 `/mcp/{id}` 是 string 形态；项目既有 conversation/message 一律用十进制字符串（ADR-015、ADR-003），统一保持 string 避免页面做类型转换。
3. **枚举用 `type ... = string` 起步**：openapi 未给 transport/auth_type/status 的可取枚举值集合（仅 string），前置做 TS 字面量联合会与后端扩展冲突。以 string 起步，页面按已知值渲染、未知值回退默认——符合 ADR-007「缺省不要过度建模」。
4. **`McpApiDTO` 不含 `auth_secret`**：严格镜像后端安全契约，确保前端类型层面就不会出现「读回密钥」的误用。
5. **字段全 snake_case 直连后端**：遵守 ADR-003 决策#3，不做 snake↔camel 映射。