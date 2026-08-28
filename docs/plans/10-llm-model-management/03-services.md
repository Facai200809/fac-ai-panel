# 步骤 3：LLM Provider / Model services 与 chat 兜底调整

> 文件：`src/services/provider.ts`、`src/services/model.ts`、`src/services/chat.ts`
> 依赖：[步骤 2](./02-apis.md)

## 目标

提供无状态业务编排层 `providerService` / `modelService` 供 pages 调用（pages 不直接依赖 apis，循架构红线）；新增 `modelService.listOptions()` 将 `/models` 响应转换为 chat 选择控件所需的 `ModelSelectOption[]`；同步调整 `services/chat.ts` 的 `DEFAULT_MODEL` 兜底语义。

## 模块结构

```
src/services/
├── provider.ts   ← 新增：透传 apis/provider
├── model.ts      ← 新增：透传 apis/model + listOptions→ModelSelectOption 转换
└── chat.ts       ← 修改：DEFAULT_MODEL 语义/注释补齐（值不动）
```

## 核心定义

```ts
// src/services/provider.ts（无状态，不持有状态、不读写 localStorage）
import type { ProviderApiDTO, CreateProviderRequest, UpdateProviderRequest } from '@/schemas/provider';
import type { PaginatedResult } from '@/schemas/common';
import type { ProviderListParams } from '@/apis/provider';
import { providerApi } from '@/apis/provider';

const providerService = {
  list(params?: ProviderListParams): Promise<PaginatedResult<ProviderApiDTO>> { return providerApi.list(params); },
  create(payload: CreateProviderRequest): Promise<ProviderApiDTO> { return providerApi.create(payload); },
  update(id: string, payload: UpdateProviderRequest): Promise<ProviderApiDTO> { return providerApi.update(id, payload); },
  remove(id: string): Promise<ProviderApiDTO> { return providerApi.remove(id); },
};
export { providerService };
```

```ts
// src/services/model.ts
import type { ModelApiDTO, CreateModelRequest, UpdateModelRequest, ModelSelectOption } from '@/schemas/model';
import type { PaginatedResult } from '@/schemas/common';
import type { ModelListParams, ModelOption } from '@/apis/model';
import { modelApi } from '@/apis/model';

const modelService = {
  list(params?: ModelListParams): Promise<PaginatedResult<ModelApiDTO>> { return modelApi.list(params); },
  create(payload: CreateModelRequest): Promise<ModelApiDTO> { return modelApi.create(payload); },
  update(id: string, payload: UpdateModelRequest): Promise<ModelApiDTO> { return modelApi.update(id, payload); },
  remove(id: string): Promise<ModelApiDTO> { return modelApi.remove(id); },
  setDefault(id: string): Promise<ModelApiDTO> { return modelApi.setDefault(id); },

  /** 登录用户模型选项（供 chat 输入框配置区）；/models 只返回超管启用的模型项，普通用户零 key 心智 */
  async listOptions(): Promise<ModelSelectOption[]> {
    const opts = await modelApi.listOptions();
    return opts.map(toSelectOption);
  },
};

/** ModelOption → Select 选项：value=model_id(字符串)，label 附 provider 名提升同名辨识 */
function toSelectOption(o: ModelOption): ModelSelectOption {
  return { value: o.model_id, label: o.provider_name ? `${o.model_name} (${o.provider_name})` : o.model_name };
}
export { modelService };
```

```ts
// src/services/chat.ts（修改）
const DEFAULT_MODEL = 'gpt-4o-mini'; // 仅作兜底；真实模型由 chat 页面经 modelService.listOptions() 选择注入后覆盖

/** createAgent 附加选项（扩展既有 CreateAgentOptions） */
interface CreateAgentOptions {
  /** 惰性建会话成功后回调 */
  onConversationCreated?: (conv: Conversation) => void;
  /** 会话绑定的模型（超管配置的 model_id；走 listOptions+onModelSelect 选中注入，覆盖 DEFAULT_MODEL） */
  model?: string;
}

const chatService = {
  // ...
  createAgent(conversationId: string | null, token: string, options?: CreateAgentOptions): ChatAgentSurface {
    return new ChatAgent({
      threadId: conversationId,
      token,
      // 闭包捕获 options.model：惰性建会话时用选中模型，缺省回退 DEFAULT_MODEL（chat-agent.ts 零感知 model）
      createConversation: () => chatService.createConversation(options?.model ? { model: options.model } : undefined),
      onConversationCreated: options?.onConversationCreated,
    });
  },
};
```

## 调用关系

```
pages/model ─► providerService / modelService ─► apis/provider|model ─► http
pages/chat  ─► modelService.listOptions() ─► apis/model.listOptions ─► GET /models
```

## 设计要点

1. services 保持无状态、纯透传（对齐 `services/tenant.ts` / `services/mcp.ts` 模式），不持有状态、不读写 localStorage、不感知 auth-store，保证可单测。
2. `listOptions` 转换放 service 层而非 components，因为 `components/f-ai-chat` 禁止依赖 services，pages 拿到 `ModelSelectOption[]` 后仅做 props 传递（见步骤 6）。
3. label 拼 provider 名是为了同名模型的多 provider 场景可辨识；无 `provider_name` 时回退纯 `model_name`。
4. `DEFAULT_MODEL` 仅作最后兜底不改触发路径：真实选择经步骤 6 注入，`services/chat.ts` 本步骤只补注释声明「真实模型由页面注入」，避免发散改动力度。