// MCP server 管理的纯类型契约：McpApiDTO / CreateMcpRequest。
// 叶子模块：只放类型，不 import 任何业务上层，无逻辑无副作用。
// 决策依据：ADR-007 §2、docs/external/openapi.yaml（components.schemas）。

/** 传输方式（openapi McpApiDTO.transport；以 string 起步，后端未约束枚举值集合） */
export type McpTransport = string;

/** 认证类型（openapi McpApiDTO.auth_type；可空） */
export type McpAuthType = string;

/** 状态（openapi McpApiDTO.status；页面据此渲染标签） */
export type McpStatus = string;

/**
 * MCP server 响应 DTO（对应 openapi McpApiDTO）。
 * 注意：不含 auth_secret 密文——创建时提交密钥，回显永不带密钥（后端安全契约）。
 */
export interface McpApiDTO {
  /** MCP server ID（雪花 ID 十进制字符串，int64 序列化为 string，对齐项目既有约定） */
  id: string;
  /** server 名称 */
  name: string;
  /** 描述（可空） */
  description: string | null;
  /** 连接端点 */
  endpoint: string;
  /** 传输方式 */
  transport: McpTransport;
  /** 认证类型（可空） */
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

/**
 * MCP server 注册请求（对应 openapi CreateMcpRequest：name / endpoint 必填，其余可空）。
 */
export interface CreateMcpRequest {
  /** server 名称（必填） */
  name: string;
  /** 连接端点（必填） */
  endpoint: string;
  /** 描述（可空） */
  description?: string | null;
  /** 认证类型（可空） */
  auth_type?: string | null;
  /** 认证密钥（可空；仅创建时提交，回显永不带） */
  auth_secret?: string | null;
}