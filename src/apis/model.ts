// 模型接口路径声明：分页列表（超管 /llm/models）/ 登录用户精简列表（/models）/ 增删改 / 设全局默认兜底。
// 决策依据：ADR-011 §4/§5、docs/external/openapi.yaml。
// 权限：/llm/models 系为 super_admin（x-auth: super_admin）；/models 为登录用户（x-auth: jwt，普通用户选模型用）。
import type { ModelApiDTO, CreateModelRequest, UpdateModelRequest } from '@/schemas/model';
import type { PaginatedResult } from '@/schemas/common';
import { http } from './base';

/** 模型列表查询参数（openapi GET /llm/models） */
interface ModelListParams {
  /** 页码（从 1 开始） */
  page?: number;
  /** 每页数量 */
  per_page?: number;
}

/** /models 精简列表返回项（openapi ModelOption：model_id / model_name / provider_name），供前端模型选择控件 */
interface ModelOption {
  model_id: string;
  model_name: string;
  provider_name: string;
}

const MODEL_PATHS = {
  list: '/llm/models',
  options: '/models',
  one: (id: string) => `/llm/models/${id}`,
  setDefault: (id: string) => `/llm/models/${id}/default`,
} as const;

const modelApi = {
  /**
   * 分页查询模型列表（openapi GET /llm/models；x-auth: super_admin，管理端）。
   * 数据边界防御：items 非数组时降级为空数组。
   */
  list(params?: ModelListParams): Promise<PaginatedResult<ModelApiDTO>> {
    return http
      .get<PaginatedResult<ModelApiDTO>>(MODEL_PATHS.list, { params })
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

  /**
   * 登录用户可见的精简模型列表（openapi GET /models；x-auth: jwt）。
   * 只返回超管启用的模型项且不含密钥，普通用户零 key 心智；供 chat 模型选择控件消费。
   * 数据边界防御：响应非数组时降级为空数组。
   */
  listOptions(): Promise<ModelOption[]> {
    return http.get<ModelOption[]>(MODEL_PATHS.options).then((r) =>
      Array.isArray(r.data) ? r.data : [],
    );
  },

  /** 创建模型（openapi POST /llm/models，provider_id 必填；返回新建 ModelApiDTO） */
  create(payload: CreateModelRequest): Promise<ModelApiDTO> {
    return http.post<ModelApiDTO>(MODEL_PATHS.list, payload).then((r) => r.data);
  },

  /** 更新模型（openapi PUT /llm/models/{id}，全字段可选） */
  update(id: string, payload: UpdateModelRequest): Promise<ModelApiDTO> {
    return http.put<ModelApiDTO>(MODEL_PATHS.one(id), payload).then((r) => r.data);
  },

  /** 删除模型（openapi DELETE /llm/models/{id}，软删；返回被删对象） */
  remove(id: string): Promise<ModelApiDTO> {
    return http.delete<ModelApiDTO>(MODEL_PATHS.one(id)).then((r) => r.data);
  },

  /** 设全局默认兜底模型（openapi POST /llm/models/{id}/default，事务先清后置；返回更新后 ModelApiDTO） */
  setDefault(id: string): Promise<ModelApiDTO> {
    return http.post<ModelApiDTO>(MODEL_PATHS.setDefault(id)).then((r) => r.data);
  },
};

export { modelApi, MODEL_PATHS };
export type { ModelListParams, ModelOption };