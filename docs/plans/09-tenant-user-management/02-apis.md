# 步骤 2：租户 / 用户接口路径声明（apis）

> 文件：`src/apis/tenant.ts`、`src/apis/user.ts`
> 依赖：[01-schemas](./01-schemas.md)

---

## 目标

新增 `/tenant/*` 与 `/user/*` 的 axios 路径声明与 CRUD 方法，沿用 mcp/agent 的 `http` + 分页防御范式，返回值一律引用 schemas 声明的类型。

---

## 模块结构

```
src/apis/
├── tenant.ts    新增：租户 CRUD（list/create/get/update/delete）
└── user.ts      新增：用户 CRUD（list/create/get/update/delete）
```

---

## 核心定义

### `src/apis/tenant.ts`

```typescript
import type { TenantApiDTO, CreateTenantRequest, UpdateTenantRequest } from '@/schemas/tenant';
import type { PaginatedResult } from '@/schemas/common';
import { http } from './base';

const TENANT_PATHS = {
  list: '/tenant/list',
  create: '/tenant/create',
  one: (id: string) => `/tenant/${id}`,
} as const;

/** 租户列表查询参数（openapi GET /tenant/list：page/per_page/status 过滤） */
interface TenantListParams {
  page?: number;
  per_page?: number;
  /** 过滤字段（等值匹配） */
  status?: string;
}

export const tenantApi = {
  /** 分页查询租户列表（items 非数组降级为空数组，对齐 mcp/skill/agent 模式） */
  list(params?: TenantListParams): Promise<PaginatedResult<TenantApiDTO>> {
    // http.get<PaginatedResult<TenantApiDTO>>(TENANT_PATHS.list, { params })
    //   .then((r) => ({ items: Array.isArray(r.data?.items) ? r.data.items : [],
    //                   total: r.data?.total ?? 0, page: r.data?.page ?? 0,
    //                   per_page: r.data?.per_page ?? 0, total_pages: r.data?.total_pages ?? 0 }))
  },
  /** 查询单个租户（GET /tenant/{id} → TenantApiDTO） */
  getById(id: string): Promise<TenantApiDTO> { /* http.get<TenantApiDTO>(TENANT_PATHS.one(id)).then(r => r.data) */ },
  /** 创建租户（POST /tenant/create → TenantApiDTO；x-auth: super_admin） */
  create(payload: CreateTenantRequest): Promise<TenantApiDTO> { /* http.post */ },
  /** 更新租户（PUT /tenant/{id} → TenantApiDTO；x-auth: super_admin） */
  update(id: string, payload: UpdateTenantRequest): Promise<TenantApiDTO> { /* http.put */ },
  /** 删除租户（DELETE /tenant/{id} → 被删 TenantApiDTO；x-auth: super_admin） */
  remove(id: string): Promise<TenantApiDTO> { /* http.delete */ },
};

export { tenantApi, TENANT_PATHS };
export type { TenantListParams };
```

### `src/apis/user.ts`

```typescript
import type { UserApiDTO, CreateUserRequest, UpdateUserRequest } from '@/schemas/user';
import type { PaginatedResult } from '@/schemas/common';
import { http } from './base';

const USER_PATHS = {
  list: '/user/list',
  create: '/user/create',
  one: (id: string) => `/user/${id}`,
} as const;

/** 用户列表查询参数（openapi GET /user/list：page/per_page/status 过滤，group_id 后置） */
interface UserListParams {
  page?: number;
  per_page?: number;
  status?: string;
  /** 本期不发；组筛选待用户组管理落地后接入（ADR-010 范围边界） */
  group_id?: string;
}

export const userApi = {
  /** 分页查询用户列表（防御降级同上） */
  list(params?: UserListParams): Promise<PaginatedResult<UserApiDTO>> { /* http.get<...> */ },
  getById(id: string): Promise<UserApiDTO> { /* http.get */ },
  create(payload: CreateUserRequest): Promise<UserApiDTO> { /* http.post */ },
  update(id: string, payload: UpdateUserRequest): Promise<UserApiDTO> { /* http.put */ },
  remove(id: string): Promise<UserApiDTO> { /* http.delete */ },
};

export { userApi, USER_PATHS };
export type { UserListParams };
```

---

## 调用关系

```
apis/tenant.ts ──http──> apis/base.ts（token 注入 / 401 拦截 / 错误规范化）
     │
     └──返回类型: schemas/tenant.TenantApiDTO / PaginatedResult
```

---

## 设计要点

1. **走统一 `http` 实例**：`apis/base.ts` 已注入 `Authorization: Bearer`、401 清登录态、`4xx/5xx → Error`。apis 层不做二次 try-catch，网络/状态错误统一规范化后由 service/pages 兜底。
2. **分页防御模式与 mcp/skill/agent 全一致**：`items` 非数组降级空数组、其余字段 `?? 0`，保证列表渲染健壮。
3. **路径用常量对象 + 模板函数**：`one: (id) => \`/tenant/${id}\`` 继承既有代码风格，ID 雪花 string 原样透传（ADR-003/指南第六节），不做 Number 转换。
4. **`group_id` 入参本期不发但类型保留**：`UserListParams` 预留 `group_id?: string`，与 ADR-010「api 层预留、待用户组落地接入」一致，杜绝无源筛选。
5. **`x-auth` 权限注释标注**：在 `create/update/remove` 处注明 `super_admin` / `admin` 门槛，提示调用方（页面/路由）的权限语义，便于审计。