// uploadService 编排测试：mock apis/upload，验证 chatService.uploadConversationFile 转发与返回透传。
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/apis/upload', () => ({
  uploadApi: {
    upload: vi.fn(),
  },
}));

import { chatService } from '@/services/chat';
import { uploadApi } from '@/apis/upload';
import type { UploadFileResponse } from '@/schemas/chat';

/** 构造 File 夹具（Node 环境无完整 File，用最小对象强转） */
function makeFile(): File {
  return { name: 'report.md', size: 3 } as File;
}

describe('chatService.uploadConversationFile', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('应转调 uploadApi.upload 并透传返回（含 file 块用的 workspace 相对路径）', async () => {
    const file = makeFile();
    const resp: UploadFileResponse = { filename: 'report.md', path: 'uploads/report.md', size: '3' };
    vi.mocked(uploadApi.upload).mockResolvedValue(resp);

    const result = await chatService.uploadConversationFile('conv-1', file);

    expect(uploadApi.upload).toHaveBeenCalledTimes(1);
    expect(uploadApi.upload).toHaveBeenCalledWith('conv-1', file);
    expect(result).toEqual(resp);
  });

  it('上传失败时应向上抛错（不吞异常）', async () => {
    vi.mocked(uploadApi.upload).mockRejectedValue(new Error('network'));
    await expect(chatService.uploadConversationFile('conv-2', makeFile())).rejects.toThrow('network');
  });
});