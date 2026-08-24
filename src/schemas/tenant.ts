// 租户管理的纯类型契约：TenantApiDTO / CreateTenantRequest / UpdateTenantRequest。
// 叶子模块：只放类型与纯常量，不 import 任何业务上层，无逻辑无副作用。
// 决策依据：ADR-010 §3、docs/external/openapi.yaml（components.schemas.Tenant 系）。

/** 租户状态（openapi 未约束枚举集合，页面据此渲染 Tag，未知值回退原文） */
export type TenantStatus = string;

/** 租户响应 DTO（对应 openapi Tenant；根实体，无 tenant_id 字段） */
export interface TenantApiDTO {
  /** 租户 ID（雪花 ID 十进制字符串，int64 序列化为 string，对齐项目既有约定） */
  id: string;
  /** 租户名 */
  name: string;
  /** 状态 */
  status: TenantStatus;
  /** 创建时间戳（int64 epoch 秒） */
  created_at: number;
  /** 更新时间戳（int64 epoch 秒） */
  updated_at: number;
}

/** 创建租户请求体（对齐 openapi CreateTenantRequest：name / status 必填） */
export interface CreateTenantRequest {
  /** 租户名（必填） */
  name: string;
  /** 状态（必填） */
  status: string;
}

/** 更新租户请求体（对齐 openapi UpdateTenantRequest：全字段可选，更新传入的非空字段） */
export interface UpdateTenantRequest {
  name?: string | null;
  status?: string | null;
}

/**
 * 变更用户租户绑定请求（对齐 openapi RebindUserRequest：POST /tenant/rebind-user）。
 * 仅超级管理员（x-auth: super_admin，跨租户平台操作）；仅修改用户 `tenant_id`，不涉及角色等其它字段。
 * 用户 / 租户 ID 为雪花 ID 十进制字符串（对齐项目 ID 约定，禁止转 Number）。
 */
export interface RebindUserRequest {
  /** 目标用户 ID */
  user_id: string;
  /** 目标租户 ID */
  tenant_id: string;
}
