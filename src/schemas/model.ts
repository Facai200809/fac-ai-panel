// 模型（Model）管理的纯类型契约：ModelApiDTO / CreateModelRequest / UpdateModelRequest / ModelSelectOption。
// 叶子模块：只放类型与纯常量，不 import 任何业务上层，无逻辑无副作用。
// 决策依据：ADR-011 §4、docs/external/openapi.yaml（components.schemas.Model 系 / ModelOption）。

/** 模型响应 DTO（对应 openapi ModelMeta / Model；模型强依赖提供方，provider_id 必填） */
export interface ModelApiDTO {
  /** 模型 ID（雪花 ID 十进制字符串） */
  id: string;
  /** 模型名（如 gpt-4o） */
  model_name: string;
  /** 所属提供方 ID（create 必填） */
  provider_id: string;
  /** 全局默认兜底模型标记（POST /llm/models/{id}/default 设置，事务先清后置） */
  is_default: boolean;
}

/** 创建模型请求体（对齐 openapi CreateModelRequest：model_name/provider_id 必填） */
export interface CreateModelRequest {
  /** 模型名（必填） */
  model_name: string;
  /** 所属提供方 ID（必填） */
  provider_id: string;
}

/** 更新模型请求体（对齐 openapi UpdateModelRequest：全字段可选） */
export interface UpdateModelRequest {
  model_name?: string | null;
  provider_id?: string | null;
}

/**
 * chat 输入框配置区模型选择控件选项。
 * value 用 model_id（雪花 ID 十进制字符串，禁止转 Number）；label 拼 provider 名提升同名模型辨识。
 * 由 services/model.listOptions() 将 /models 精简列表（ModelOption）转换为 {value,label} 供 components 消费。
 */
export interface ModelSelectOption {
  /** 模型 ID（十进制字符串） */
  value: string;
  /** 展示文案（形如 `model_name (provider_name)`） */
  label: string;
}