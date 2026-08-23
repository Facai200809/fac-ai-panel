# 步骤 3：租户 / 用户业务编排（services）

> 文件：`src/services/tenant.ts`、`src/services/user.ts`
> 依赖：[02-apis](./02-apis.md)

---

## 目标

新增租户、用户透明透传的服务层，供页面调用。保持无状态、不持有 UI、不读写 localStorage（持久化归 store），对齐 `services/mcp.ts` / `services/skill.ts` / `services/agent.ts`。

---

## 模块结构

```
src/services/
├── tenant.ts    新增
└── user.ts      新增
```

---

## 核心定义

### `src/services/tenant.ts`

```typescript
import type { TenantApiDTO, CreateTenantRequest, UpdateTenantRequest } from '@/schemas/tenant';
import type { PaginatedResult } from '@/schemas/common';
import { tenantApi } from '@/apis/tenant';
import type { TenantListParams } from '@/apis/tenant';

const tenantService = {
  list(params?: TenantListParams): Promise<PaginatedResult<TenantApiDTO>> { return tenantApi.list(params); },
  getById(id: string): Promise<TenantApiDTO> { return tenantApi.getById(id); },
  create(payload: CreateTenantRequest): Promise<TenantApiDTO> { return tenantApi.create(payload); },
  update(id: string, payload: UpdateTenantRequest): Promise<TenantApiDTO> { return tenantApi.update(id, payload); },
  remove(id: string): Promise<TenantApiDTO> { return tenantApi.remove(id); },
};

export { tenantService };
```

### `src/services/user.ts`

```typescript
import type { UserApiDTO, CreateUserRequest, UpdateUserRequest } from '@/schemas/user';
import type { PaginatedResult } from '@/schemas/common';
import { userApi } from '@/apis/user';
import type { UserListParams } from '@/apis/user';

const userService = {
  list(params?: UserListParams): Promise<PaginatedResult<UserApiDTO>> { return userApi.list(params); },
  getById(id: string): Promise<UserApiDTO> { return userApi.getById(id); },
  create(payload: CreateUserRequest): Promise<UserApiDTO> { return userApi.create(payload); },
  update(id: string, payload: UpdateUserRequest): Promise<UserApiDTO> { return userApi.update(id, payload); },
  remove(id: string): Promise<UserApiDTO> { return userApi.remove(id); },
};

export { userService };
```

---

## 调用关系

```
pages/tenant ──> tenantService ──> tenantApi ──> base.http
pages/user   ──> userService   ──> userApi   ──> base.http
```

---

## 设计要点

1. **纯透传、无业务逻辑**：租户 / 用户服务仅编排 apis 调用，不掺入分页转换、权限判断或格式化（格式化/角色映射留在页面与 `f-status-tag`）。
2. **无状态便于单测**：service 不持有任何模块级可变状态，依赖仅 `apis` + `schemas`，满足架构依赖白名单且便于集成测试 mock apis 验证透传。
3. **页面不直连 apis**：遵循架构红线「pages 不直接依赖 apis」，一律经 service 中转，为后续在 service 层注入统一逻辑保留位置。