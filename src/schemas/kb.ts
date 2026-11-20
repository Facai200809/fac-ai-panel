// 知识库管理的纯类型契约（对应后端 openapi /kb，ADR-064）。
// 叶子模块：只放类型，不 import 任何业务上层，无逻辑无副作用。
// id / kb_id / agent_id 等雪花 ID 字段：后端序列化为 string（对齐项目既有约定，见 skill.ts 注释）。

/** 文档 ingestion 状态机（openapi KbDocumentDTO.status） */
export type KbDocumentStatus =
  | 'uploaded'
  | 'parsing'
  | 'chunking'
  | 'embedding'
  | 'ready'
  | 'failed';

/** 知识库 DTO（openapi KbApiDTO） */
export interface KbApiDTO {
  id: string;
  tenant_id: string;
  name: string;
  description: string | null;
  /** 绑定的 embedding 模型（模型库 llm_models.id；null = 用 [kb] 配置内联 provider） */
  embedding_model_id: string | null;
  created_at: number;
  updated_at: number;
}

/** 文档 DTO（openapi KbDocumentDTO，含 ingestion 进度） */
export interface KbDocumentDTO {
  id: string;
  kb_id: string;
  title: string;
  status: KbDocumentStatus;
  error: string | null;
  embedding_model: string | null;
  embedding_dim: number | null;
  chunk_count: number;
  /** embedding 模型变更待重建 */
  stale: boolean;
  created_at: number;
  updated_at: number;
}

/** agent ↔ 知识库关联 DTO（openapi KbBindingDTO） */
export interface KbBindingDTO {
  id: string;
  agent_id: string;
  kb_id: string;
  enabled: boolean;
  created_at: number;
}

/** 创建知识库请求（openapi KbCreateRequest） */
export interface KbCreateRequest {
  name: string;
  description?: string;
  /** embedding 模型（模型库 llm_models.id，可空 = 用 [kb] 配置内联 provider） */
  embedding_model_id?: string | null;
}

/** 更新知识库请求体（全字段可选，openapi KbUpdateRequest） */
export interface KbUpdateRequest {
  name?: string;
  description?: string;
  embedding_model_id?: string | null;
}

/** 模型库候选 embedding 模型项（openapi KbEmbeddingModelOption，GET /kb/embedding-models） */
export interface KbEmbeddingModelOption {
  id: string;
  model_name: string;
  provider_name: string;
  /** 向量维度（一期支持 1024 / 2048） */
  embedding_dim: number | null;
}

/** 上传 markdown 文档请求（openapi KbDocumentCreateRequest） */
export interface KbDocumentCreateRequest {
  title: string;
  content: string;
}

/** 绑定 agent 请求（openapi KbBindingCreateRequest） */
export interface KbBindingCreateRequest {
  agent_id: string;
  enabled?: boolean;
}
