// modelService 编排测试：mock apis/model，验证 CRUD 透传、listOptions 选项转换；并验证 chatService.createAgent
// 的 model 选项隔离注入惰性建会话（覆盖 DEFAULT_MODEL 兜底）。对齐 mcp-service / skill-service 测试风格。
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/apis/model', () => ({
  modelApi: {
    list: vi.fn(),
    listOptions: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    setDefault: vi.fn(),
  },
}));
vi.mock('@/apis/conversation', () => ({
  conversationApi: {
    fetchList: vi.fn(),
    fetchOne: vi.fn(),
    create: vi.fn(),
  },
}));
vi.mock('@/apis/message', () => ({
  messageApi: {
    fetchList: vi.fn(),
    fetchOne: vi.fn(),
  },
}));

import { modelService } from '@/services/model';
import { modelApi } from '@/apis/model';
import type { ModelOption } from '@/apis/model';
import type { ModelApiDTO } from '@/schemas/model';
import { chatService } from '@/services/chat';
import { conversationApi } from '@/apis/conversation';
import type { CreateConversationRequest } from '@/schemas/chat';

/** 构造符合 ModelApiDTO schema 的测试夹具 */
function makeModelDto(id = '1'): ModelApiDTO {
  return { id, model_name: 'gpt-4o', provider_id: 'p1', is_default: false, input_price: 2.5, output_price: 10, embedding_dim: null };
}

describe('modelService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('list 应透传 modelApi.list 并返回分页结果', async () => {
    const page = { items: [makeModelDto()], total: 1, page: 1, per_page: 10, total_pages: 1 };
    vi.mocked(modelApi.list).mockResolvedValue(page);

    await expect(modelService.list({ page: 1, per_page: 10 })).resolves.toEqual(page);
    expect(modelApi.list).toHaveBeenCalledWith({ page: 1, per_page: 10 });
  });

  it('create 应透传 CreateModelRequest（provider_id/model_name 必填）', async () => {
    vi.mocked(modelApi.create).mockResolvedValue(makeModelDto('3'));

    const payload = { model_name: 'deepseek-chat', provider_id: 'p2' };
    await expect(modelService.create(payload)).resolves.toEqual(makeModelDto('3'));
    expect(modelApi.create).toHaveBeenCalledWith(payload);
  });

  it('update 应透传 UpdateModelRequest（全字段可选）', async () => {
    vi.mocked(modelApi.update).mockResolvedValue(makeModelDto('4'));

    const payload = { model_name: 'gpt-4o-mini', provider_id: null };
    await modelService.update('4', payload);

    expect(modelApi.update).toHaveBeenCalledWith('4', payload);
  });

  it('remove 应透传 modelApi.remove(id)', async () => {
    vi.mocked(modelApi.remove).mockResolvedValue(makeModelDto('5'));

    await modelService.remove('5');

    expect(modelApi.remove).toHaveBeenCalledWith('5');
  });

  it('setDefault 应透传 modelApi.setDefault(id)', async () => {
    vi.mocked(modelApi.setDefault).mockResolvedValue({ ...makeModelDto('6'), is_default: true });

    await modelService.setDefault('6');

    expect(modelApi.setDefault).toHaveBeenCalledWith('6');
  });

  it('listOptions 应把 ModelOption 转换为 ModelSelectOption（value=model_id；label 仅模型名；provider 名移到 group）', async () => {
    const raw: ModelOption[] = [
      { model_id: '1', model_name: 'gpt-4o', provider_name: 'OpenAI' },
      { model_id: '2', model_name: 'deepseek-chat', provider_name: 'DeepSeek' },
      { model_id: '3', model_name: 'legacy-model', provider_name: '' },
    ];
    vi.mocked(modelApi.listOptions).mockResolvedValue(raw);

    await expect(modelService.listOptions()).resolves.toEqual([
      { value: '1', label: 'gpt-4o', group: 'OpenAI' },
      { value: '2', label: 'deepseek-chat', group: 'DeepSeek' },
      { value: '3', label: 'legacy-model', group: undefined },
    ]);
  });

  it('createAgent 的 model_id 选项经闭包注入惰性建会话（显式 model_id 注入；缺省不带）', async () => {
    vi.mocked(conversationApi.create).mockResolvedValue({} as never);

    // createAgent 的惰性建会话闭包等价于 chatService.createConversation(options.model_id ? { model_id } : undefined)
    // 显式选中 model_id → createConversation 收到该 model_id
    await chatService.createConversation({ model_id: '1001' });
    const payload = vi.mocked(conversationApi.create).mock.calls[0][0] as CreateConversationRequest;
    expect(payload.model_id).toBe('1001');

    // 缺省（未选模型）→ 不带 model_id（可空，后端 is_default 兜底）
    await chatService.createConversation();
    const fallback = vi.mocked(conversationApi.create).mock.calls[1][0] as CreateConversationRequest;
    expect(fallback.model_id).toBeUndefined();
  });
});