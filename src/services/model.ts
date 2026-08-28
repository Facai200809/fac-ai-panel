// 模型业务编排：透传 apis/model + /models 精简列表 → chat 选择控件选项转换。
// service 不持有状态、不读写 localStorage，保持无状态 / 可单测。决策依据：ADR-011 §4/§5。
import type {
  ModelApiDTO,
  CreateModelRequest,
  UpdateModelRequest,
  ModelSelectOption,
} from '@/schemas/model';
import type { PaginatedResult } from '@/schemas/common';
import { modelApi } from '@/apis/model';
import type { ModelListParams, ModelOption } from '@/apis/model';

const modelService = {
  /** 分页查询模型列表（超管管理端） */
  list(params?: ModelListParams): Promise<PaginatedResult<ModelApiDTO>> {
    return modelApi.list(params);
  },

  /** 创建模型 */
  create(payload: CreateModelRequest): Promise<ModelApiDTO> {
    return modelApi.create(payload);
  },

  /** 更新模型（全字段可选） */
  update(id: string, payload: UpdateModelRequest): Promise<ModelApiDTO> {
    return modelApi.update(id, payload);
  },

  /** 删除模型 */
  remove(id: string): Promise<ModelApiDTO> {
    return modelApi.remove(id);
  },

  /**
   * 设全局默认兜底模型（openapi POST /llm/models/{id}/default，事务先清后置）。
   * 返回更新后 ModelApiDTO；页面刷新列表使 is_default 标记归位。
   */
  setDefault(id: string): Promise<ModelApiDTO> {
    return modelApi.setDefault(id);
  },

  /** 登录用户模型选项（供 chat 输入框配置区）；/models 只返回超管启用的模型项，普通用户零 key 心智 */
  async listOptions(): Promise<ModelSelectOption[]> {
    const opts = await modelApi.listOptions();
    return opts.map(toSelectOption);
  },
};

/** ModelOption → Select 选项：value=model_id(字符串，勿转 Number)；label 附 provider 名提升同名模型辨识 */
function toSelectOption(o: ModelOption): ModelSelectOption {
  return {
    value: o.model_id,
    label: o.provider_name ? `${o.model_name} (${o.provider_name})` : o.model_name,
  };
}

export { modelService };