# 步骤 1：LLM Provider / Model schemas

> 文件：`src/schemas/provider.ts`、`src/schemas/model.ts`
> 依赖：无（叶子模块）

## 目标

新建 provider 与 model 两个领域的纯类型契约，字段 snake_case 直连 `docs/external/openapi.yaml` 的 `ProviderMeta` / `ModelMeta` / 请求/响应结构。复用 `schemas/common.ts` 的 `PaginatedResult<T>`。

## 模块结构

```
src/schemas/
├── provider.ts     ← 新增：ProviderApiDTO / CreateProviderRequest / UpdateProviderRequest
├── model.ts        ← 新增：ModelApiDTO / CreateModelRequest / UpdateModelRequest / ModelSelectOption（chat 选择控件用）
└── common.ts       ← 已有：PaginatedResult<T>（复用）
```

## 核心定义

```ts
// src/schemas/provider.ts（叶子：纯类型无逻辑）
/** 提供方响应 DTO（对应 openapi ProviderMeta；响应不含 api_key 明文） */
interface ProviderApiDTO {
  /** 提供方 ID（雪花 ID 十进制字符串） */
  id: string;
  /** 展示名 */
  name: string;
  /** provider 适配名（如 openai / deepseek） */
  provider: string;
  /** base_url（如 https://api.openai.com/v1） */
  base_url: string;
  /** 创建时间戳（int64 epoch 秒，展示格式化归页面） */
  created_at: number;
  /** 更新时间戳 */
  updated_at: number;
}

/** 创建提供方请求体（openapi CreateProviderRequest：name/base_url/provider/api_key 必填；api_key 明文，gateway RSA 加密落库） */
interface CreateProviderRequest {
  name: string;
  base_url: string;
  provider: string;
  api_key: string;
}

/** 更新提供方请求体（openapi UpdateProviderRequest：全字段可选；api_key 提供时重加密、None 不更新） */
interface UpdateProviderRequest {
  name?: string | null;
  base_url?: string | null;
  provider?: string | null;
  api_key?: string | null;
}
```

```ts
// src/schemas/model.ts（叶子）
/** 模型响应 DTO（对应 openapi ModelMeta） */
interface ModelApiDTO {
  id: string;
  model_name: string;
  /** 所属提供方 ID */
  provider_id: string;
  /** 全局默认兜底模型标记 */
  is_default: boolean;
}

/** 创建模型请求体（openapi CreateModelRequest：model_name/provider_id 必填） */
interface CreateModelRequest {
  model_name: string;
  provider_id: string;
}

/** 更新模型请求体（openapi UpdateModelRequest：全字段可选） */
interface UpdateModelRequest {
  model_name?: string | null;
  provider_id?: string | null;
}

/** chat 模型选择控件选项（由 ModelOption 转换为 {value,label}；value 用 model_id，label 拼 provider 名提升辨识） */
interface ModelSelectOption {
  value: string;        // model_id（十进制字符串，勿转 Number）
  label: string;        // 形如 `model_name (provider_name)`
}
```

`openapi ModelOption` 三字段（`model_id` / `model_name` / `provider_name`，经 `/models` GET 返回给登录用户）在 `apis/model.ts` listOptions 返回用，转换发生在 `services/model.ts`。

## 调用关系

```
pages/chat ─► services/model ─► apis/model ─► schemas/model.ModelApiDTO / ModelSelectOption
pages/model ─► services/model / provider ─► schemas/model|provider
```

## 设计要点

1. `provider.ts`/`model.ts` 独立文件，与 openapi 域一一对应（循 ADR-009 的独立 schema 约定），不并入单一 `llm.ts`——避免与 chat/agent 等既有域混淆。
2. api_key 只在 `CreateProviderRequest` / `UpdateProviderRequest` 出现，`ProviderApiDTO` 响应**不含** api_key（openapi 语义），从类型层杜绝明文泄漏。
3. `ModelSelectOption` 放 schemas 而非 components，因为它是跨层契约（services 产出、components 消费），value 必须保留字符串（雪花 ID 不会超 Number 精度但约定统一字符串）。
4. `created_at`/`updated_at` 保持 int64 裸数字，展示格式化归页面，与 tenant/agent 等既有页一致。