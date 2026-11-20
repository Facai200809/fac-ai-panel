// 知识库业务编排：透传 apis/kb。service 不持有状态（对齐 services/skill.ts 模式）。
// 决策依据：fac-ai-rs ADR-064（知识库一期）。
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
import { kbApi } from '@/apis/kb';
import type { KbListParams } from '@/apis/kb';

const kbService = {
  /** 分页查询知识库列表 */
  list(params?: KbListParams): Promise<PaginatedResult<KbApiDTO>> {
    return kbApi.list(params);
  },

  /** 创建知识库 */
  create(body: KbCreateRequest): Promise<KbApiDTO> {
    return kbApi.create(body);
  },

  /** 更新知识库（name/description/embedding_model_id 缺省不更新） */
  update(id: string, body: KbUpdateRequest): Promise<KbApiDTO> {
    return kbApi.update(id, body);
  },

  /** 模型库候选 embedding 模型列表 */
  listEmbeddingModels(): Promise<KbEmbeddingModelOption[]> {
    return kbApi.embeddingModels();
  },

  /** 删除知识库（软删，级联文档/chunk/绑定） */
  remove(id: string): Promise<KbApiDTO> {
    return kbApi.remove(id);
  },

  /** 上传 markdown 文档（前端读文件文本后直传内容；入 ingestion 队列） */
  uploadDocument(kbId: string, body: KbDocumentCreateRequest): Promise<KbDocumentDTO> {
    return kbApi.uploadDocument(kbId, body);
  },

  /** 文档列表（含 ingestion 状态） */
  listDocuments(kbId: string, params?: KbListParams): Promise<PaginatedResult<KbDocumentDTO>> {
    return kbApi.listDocuments(kbId, params);
  },

  /** 重试失败文档 */
  retryDocument(kbId: string, docId: string): Promise<KbDocumentDTO> {
    return kbApi.retryDocument(kbId, docId);
  },

  /** 请求重建向量（embedding 模型变更场景） */
  reembedDocument(kbId: string, docId: string): Promise<KbDocumentDTO> {
    return kbApi.reembedDocument(kbId, docId);
  },

  /** 删除文档 */
  removeDocument(kbId: string, docId: string): Promise<KbDocumentDTO> {
    return kbApi.removeDocument(kbId, docId);
  },

  /** 查询 agent 关联列表 */
  listBindings(kbId: string): Promise<KbBindingDTO[]> {
    return kbApi.listBindings(kbId);
  },

  /** 绑定 agent */
  bindAgent(kbId: string, body: KbBindingCreateRequest): Promise<KbBindingDTO> {
    return kbApi.bindAgent(kbId, body);
  },

  /** 解绑 agent */
  unbindAgent(kbId: string, agentId: string): Promise<KbBindingDTO> {
    return kbApi.unbindAgent(kbId, agentId);
  },
};

export { kbService };
