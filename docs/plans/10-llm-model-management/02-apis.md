# 步骤 2：LLM Provider / Model apis

> 文件：`src/apis/provider.ts`、`src/apis/model.ts`
> 依赖：[步骤 1](./01-schemas.md)

## 目标

声明 `/llm/providers`、`/llm/models`、`/llm/models/{id}/default`、`/models` 的接口路径与请求方法，全部走 `apis/base.ts` 的 `http` 实例（错误规范化、401 登出）。权限均由后端 `x-auth: super_admin` 兜底，前端不重复拦截。

## 模块结构

```
src/apis/
├── base.ts       ← 已有：http 实例（复用）
├── provider.ts   ← 新增
└── model.ts      ← 新增
```

## 核心定义

```ts
// src/apis/provider.ts
import type { ProviderApiDTO, CreateProviderRequest, UpdateProviderRequest } from '@/schemas/provider';
import type { PaginatedResult } from '@/schemas/common';
import { http } from './base';

const PROVIDER_PATHS = {
  list: '/llm/providers',
  one: (id: string) => `/llm/providers/${id}`,
} as const;

interface ProviderListParams {
  page?: number;
  per_page?: number;
}

const providerApi = {
  list(params?: ProviderListParams): Promise<PaginatedResult<ProviderApiDTO>> {
    // GET /llm/providers?page&per_page；items 非数组降级为空数组（对齐既有模式）
    // 返回 { items, total, page, per_page, total_pages }（防御 items）
    return http.get<PaginatedResult<ProviderApiDTO>>(PROVIDER_PATHS.list, { params }).then((r) =>
      normalizePaginated(r.data),
    );
  },
  create(payload: CreateProviderRequest): Promise<ProviderApiDTO> {
    // POST /llm/providers → r.data
    return http.post<ProviderApiDTO>(PROVIDER_PATHS.list, payload).then((r) => r.data);
  },
  update(id: string, payload: UpdateProviderRequest): Promise<ProviderApiDTO> {
    // PUT /llm/providers/{id} → r.data
    return http.put<ProviderApiDTO>(PROVIDER_PATHS.one(id), payload).then((r) => r.data);
  },
  remove(id: string): Promise<ProviderApiDTO> {
    // DELETE /llm/providers/{id}（软删；需先处理其下模型）→ r.data
    return http.delete<ProviderApiDTO>(PROVIDER_PATHS.one(id)).then((r) => r.data);
  },
};
export { providerApi, PROVIDER_PATHS };
export type { ProviderListParams };
```

```ts
// src/apis/model.ts
import type { ModelApiDTO, CreateModelRequest, UpdateModelRequest } from '@/schemas/model';
import type { PaginatedResult } from '@/schemas/common';
import { http } from './base';

const MODEL_PATHS = {
  list: '/llm/models',
  options: '/models',               // 登录用户可见（x-auth: jwt），非 /llm 前缀
  one: (id: string) => `/llm/models/${id}`,
  setDefault: (id: string) => `/llm/models/${id}/default`,
} as const;

interface ModelListParams {
  page?: number;
  per_page?: number;
}

/** /models 响应：ModelOption 数组 */
interface ModelOption {
  model_id: string;
  model_name: string;
  provider_name: string;
}

const modelApi = {
  list(params?: ModelListParams): Promise<PaginatedResult<ModelApiDTO>> {
    // GET /llm/models → normalizePaginated（防御 items）
    return http.get<PaginatedResult<ModelApiDTO>>(MODEL_PATHS.list, { params }).then((r) =>
      normalizePaginated(r.data),
    );
  },
  listOptions(): Promise<ModelOption[]> {
    // GET /models → 返回 ModelOption[]；防御：非数组降级 []
    return http.get<ModelOption[]>(MODEL_PATHS.options).then((r) =>
      Array.isArray(r.data) ? r.data : [],
    );
  },
  create(payload: CreateModelRequest): Promise<ModelApiDTO> {
    // POST /llm/models（provider_id 必填）→ r.data
  },
  update(id: string, payload: UpdateModelRequest): Promise<ModelApiDTO> {
    // PUT /llm/models/{id}
  },
  remove(id: string): Promise<ModelApiDTO> {
    // DELETE /llm/models/{id}（软删）
  },
  setDefault(id: string): Promise<ModelApiDTO> {
    // POST /llm/models/{id}/default（事务先清后置）→ r.data
  },
};
export { modelApi, MODEL_PATHS, type ModelOption };
export type { ModelListParams };
```

`normalizePaginated` 为两种 list 共用的分页防御（见下"设计要点"），可将分页降级逻辑抽到 `apis/base.ts` 导出或局部 `helper`（循复用优先）。

## 调用关系

```
pages → services/provider|model → apis/provider|model → http(base) → /api + Vite proxy → 后端 /llm/*
```

## 设计要点

1. `/models`（listOptions）与 `/llm/models`（list）是**两个不同接口**：前者 `x-auth: jwt` 供登录用户选模型，后者 `x-auth: super_admin` 供超管管理。分开方法，勿混用，避免普通用户触达超管语义。
2. 分页响应防御（items 非数组降级）在 list 内联处理；`normalizePaginated` 若在 base 已有则复用，否则两个 list 局部实现（不强行抽公共层，避免过度设计）。
3. `ModelOption` 类型放 `apis/model.ts` 局部即可（仅服务端响应中间形），不与 `schemas/model.ts` 的 `ModelApiDTO` 混淆；因它直接对应 openapi schema，也可下沉 schemas——由编码阶段按「共享层复用优先」决策，计划默认放 apis 局部减小跨层面。
4. `setDefault` 用 POST（openapi 定义），命名为语义化 `setDefault` 而非 `default`，避免与关键字冲突。