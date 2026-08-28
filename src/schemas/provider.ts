// 提供方（Provider）管理的纯类型契约：ProviderApiDTO / CreateProviderRequest / UpdateProviderRequest。
// 叶子模块：只放类型与纯常量，不 import 任何业务上层，无逻辑无副作用。
// 决策依据：ADR-011 §4、docs/external/openapi.yaml（components.schemas.Provider 系）。
// 仅超级管理员（x-auth: super_admin）可读写的 /llm/providers 资源。

/** 提供方响应 DTO（对应 openapi Provider / ProviderMeta；响应不含 api_key 明文） */
export interface ProviderApiDTO {
  /** 提供方 ID（雪花 ID 十进制字符串，int64 序列化为 string，对齐项目既有约定） */
  id: string;
  /** 展示名 */
  name: string;
  /** provider 适配名（如 openai / deepseek） */
  provider: string;
  /** base_url（如 https://api.openai.com/v1） */
  base_url: string;
  /** 创建时间戳（int64 epoch 秒） */
  created_at: number;
  /** 更新时间戳（int64 epoch 秒） */
  updated_at: number;
}

/** 创建提供方请求体（对齐 openapi CreateProviderRequest：name/base_url/provider/api_key 必填） */
export interface CreateProviderRequest {
  /** 展示名（必填） */
  name: string;
  /** base_url（必填） */
  base_url: string;
  /** provider 适配名（必填） */
  provider: string;
  /** api-key 明文入参；gateway 侧 RSA 加密落库，响应不回读（前端仅在创建/重加密时经手明文） */
  api_key: string;
}

/** 更新提供方请求体（对齐 openapi UpdateProviderRequest：全字段可选；api_key 提供时重加密、None 不更新） */
export interface UpdateProviderRequest {
  name?: string | null;
  base_url?: string | null;
  provider?: string | null;
  /** 提交即重加密落库；留空 / undefined 不变更密钥 */
  api_key?: string | null;
}