// 用户文件上传接口路径声明（POST /upload/{conversation_id}）。经 axios，后端裸返回。
// multipart/form-data，字段 file（单个文件）；返回 workspace 相对路径（如 uploads/report.md），
// 前端将其放入 POST /chat 消息的 file 块，AI 据此调 read_file 读取分析（ADR-053）。
// 决策依据：docs/external/openapi.yaml（POST /upload/{conversation_id}，JWT 鉴权 + 归属校验 + 扩展名白名单 + 10MB 上限）。
import type { UploadFileResponse } from '@/schemas/chat';
import { http } from './base';

const UPLOAD_PATHS = {
  upload: (conversationId: string) => `/upload/${conversationId}`,
} as const;

const uploadApi = {
  /**
   * 上传用户文件到会话工作空间 uploads/ 目录（openapi POST /upload/{conversation_id}）。
   * 返回 UploadFileResponse{ filename, path, size }，path 为 workspace 相对路径（前端放入消息 file 块）。
   * axios 对 FormData 自动设置 multipart/form-data 边界，不手动指定 Content-Type（否则丢 boundary）。
   */
  upload(conversationId: string, file: File): Promise<UploadFileResponse> {
    const formData = new FormData();
    formData.append('file', file);
    return http.post<UploadFileResponse>(UPLOAD_PATHS.upload(conversationId), formData).then((r) => r.data);
  },
};

export { uploadApi, UPLOAD_PATHS };