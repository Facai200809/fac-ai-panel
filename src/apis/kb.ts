// 知识库接口路径声明：/kb 资源组（创建/列表/详情/删除、文档上传/列表/详情/删除/重试/重建、
// agent 关联绑定管理）。经 axios，后端裸返回。对应后端 openapi /kb（fac-ai-rs PR #4，ADR-064）。
import type {
  KbApiDTO,
  KbBindingCreateRequest,
  KbBindingDTO,
  KbCreateRequest,
  KbDocumentCreateRequest,
  KbDocumentDTO,
  KbEmbeddingModelOption,
  KbUpdateRequest,
} from '@/schemas/kb';
import type { PaginatedResult } from '@/schemas/common';
import { http } from './base';

const KB_PATHS = {
  list: '/kb/list',
  create: '/kb/create',
  one: (id: string) => `/kb/${id}`,
  embeddingModels: '/kb/embedding-models',
  documents: (kbId: string) => `/kb/${kbId}/documents`,
  document: (kbId: string, docId: string) => `/kb/${kbId}/documents/${docId}`,
  retry: (kbId: string, docId: string) => `/kb/${kbId}/documents/${docId}/retry`,
  reembed: (kbId: string, docId: string) => `/kb/${kbId}/documents/${docId}/re-embed`,
  bindings: (kbId: string) => `/kb/${kbId}/agents`,
  binding: (kbId: string, agentId: string) => `/kb/${kbId}/agents/${agentId}`,
} as const;

interface KbListParams {
  page?: number;
  per_page?: number;
}

const kbApi = {
  /** 分页查询知识库列表（openapi GET /kb/list） */
  list(params?: KbListParams): Promise<PaginatedResult<KbApiDTO>> {
    return http.get<PaginatedResult<KbApiDTO>>(KB_PATHS.list, { params }).then((r) => {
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

  /** 创建知识库（openapi POST /kb/create） */
  create(body: KbCreateRequest): Promise<KbApiDTO> {
    return http.post<KbApiDTO>(KB_PATHS.create, body).then((r) => r.data);
  },

  /** 更新知识库（openapi PUT /kb/{id}：name/description/embedding_model_id 缺省不更新） */
  update(id: string, body: KbUpdateRequest): Promise<KbApiDTO> {
    return http.put<KbApiDTO>(KB_PATHS.one(id), body).then((r) => r.data);
  },

  /** 模型库候选 embedding 模型列表（openapi GET /kb/embedding-models） */
  embeddingModels(): Promise<KbEmbeddingModelOption[]> {
    return http.get<KbEmbeddingModelOption[]>(KB_PATHS.embeddingModels).then((r) =>
      Array.isArray(r.data) ? r.data : [],
    );
  },

  /** 删除知识库（openapi DELETE /kb/{id}：软删并级联软删文档/chunk/绑定） */
  remove(id: string): Promise<KbApiDTO> {
    return http.delete<KbApiDTO>(KB_PATHS.one(id)).then((r) => r.data);
  },

  /** 上传 markdown 文档（openapi POST /kb/{id}/documents，入 ingestion 队列） */
  uploadDocument(kbId: string, body: KbDocumentCreateRequest): Promise<KbDocumentDTO> {
    return http.post<KbDocumentDTO>(KB_PATHS.documents(kbId), body).then((r) => r.data);
  },

  /** 文档列表（openapi GET /kb/{id}/documents，含状态进度） */
  listDocuments(kbId: string, params?: KbListParams): Promise<PaginatedResult<KbDocumentDTO>> {
    return http
      .get<PaginatedResult<KbDocumentDTO>>(KB_PATHS.documents(kbId), { params })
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

  /** 重试失败文档（openapi POST /kb/{id}/documents/{docId}/retry，仅 failed） */
  retryDocument(kbId: string, docId: string): Promise<KbDocumentDTO> {
    return http.post<KbDocumentDTO>(KB_PATHS.retry(kbId, docId)).then((r) => r.data);
  },

  /** 请求重建向量（openapi POST /kb/{id}/documents/{docId}/re-embed，仅 ready） */
  reembedDocument(kbId: string, docId: string): Promise<KbDocumentDTO> {
    return http.post<KbDocumentDTO>(KB_PATHS.reembed(kbId, docId)).then((r) => r.data);
  },

  /** 删除文档（openapi DELETE /kb/{id}/documents/{docId}） */
  removeDocument(kbId: string, docId: string): Promise<KbDocumentDTO> {
    return http.delete<KbDocumentDTO>(KB_PATHS.document(kbId, docId)).then((r) => r.data);
  },

  /** 查询 agent 关联列表（openapi GET /kb/{id}/agents） */
  listBindings(kbId: string): Promise<KbBindingDTO[]> {
    return http.get<KbBindingDTO[]>(KB_PATHS.bindings(kbId)).then((r) =>
      Array.isArray(r.data) ? r.data : [],
    );
  },

  /** 绑定 agent（openapi POST /kb/{id}/agents，幂等） */
  bindAgent(kbId: string, body: KbBindingCreateRequest): Promise<KbBindingDTO> {
    return http.post<KbBindingDTO>(KB_PATHS.bindings(kbId), body).then((r) => r.data);
  },

  /** 解绑 agent（openapi DELETE /kb/{id}/agents/{agentId}） */
  unbindAgent(kbId: string, agentId: string): Promise<KbBindingDTO> {
    return http.delete<KbBindingDTO>(KB_PATHS.binding(kbId, agentId)).then((r) => r.data);
  },
};

export { kbApi, KB_PATHS };
export type { KbListParams };
