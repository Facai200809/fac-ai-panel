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
  /** 输入单价（元/M：每百万输入 token 的人民币单价；0 = 未定价，ADR-062） */
  input_price: number;
  /** 输出单价（元/M：每百万输出 token 的人民币单价；0 = 未定价，ADR-062） */
  output_price: number;
  /** embedding 向量维度标注（仅 embedding 用途模型；一期支持 1024 / 2048，ADR-064 修订） */
  embedding_dim: number | null;
}

/** 创建模型请求体（对齐 openapi CreateModelRequest：model_name/provider_id 必填） */
export interface CreateModelRequest {
  /** 模型名（必填） */
  model_name: string;
  /** 所属提供方 ID（必填） */
  provider_id: string;
  /** 输入单价（元/M，可选，不传 = 0 未定价，ADR-062） */
  input_price?: number;
  /** 输出单价（元/M，可选，不传 = 0 未定价，ADR-062） */
  output_price?: number;
  /** embedding 向量维度（仅 embedding 用途模型；一期支持 1024 / 2048，ADR-064 修订） */
  embedding_dim?: number | null;
}

/** 更新模型请求体（对齐 openapi UpdateModelRequest：全字段可选） */
export interface UpdateModelRequest {
  model_name?: string | null;
  provider_id?: string | null;
  /** 输入单价（元/M，null = 不更新，ADR-062） */
  input_price?: number | null;
  /** 输出单价（元/M，null = 不更新，ADR-062） */
  output_price?: number | null;
  /** embedding 向量维度（null = 不更新，ADR-064 修订） */
  embedding_dim?: number | null;
}

/**
 * chat 输入框配置区模型选择控件选项。
 * value 用 model_id（雪花 ID 十进制字符串，禁止转 Number）；label 为模型名（provider 名移到 group，
 * 由组件以 Select.OptionGroup 分组标题展示，避免选项文案冗余）。
 * 由 services/model.listOptions() 将 /models 精简列表（ModelOption）转换为 {value,label,group} 供 components 消费。
 */
export interface ModelSelectOption {
  /** 模型 ID（十进制字符串） */
  value: string;
  /** 展示文案（仅模型名，如 `gpt-4o`） */
  label: string;
  /** 所属提供方名（可选；作为 Select 分组标题。缺失时组件归入「其他」） */
  group?: string;
}