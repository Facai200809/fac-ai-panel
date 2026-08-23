# 步骤 1：租户 / 用户 DTO 与请求体（schemas）

> 文件：`src/schemas/tenant.ts`、`src/schemas/user.ts`
> 依赖：无（叶子模块）

---

## 目标

新增租户、用户两个领域的纯类型契约：响应 DTO、创建/更新请求体、角色枚举与中文标签常量。叶子模块，只放类型与纯常量，无逻辑无副作用。

---

## 模块结构

```
src/schemas/
├── tenant.ts    新增
└── user.ts      新增
```

---

## 核心定义

### `src/schemas/tenant.ts`（对齐 openapi `Tenant` / `CreateTenantRequest` / `UpdateTenantRequest`）

```typescript
/** 租户状态（openapi 未约束枚举集合，页面据此渲染 Tag） */
export type TenantStatus = string;

/** 租户响应 DTO（对齐 openapi Tenant；根实体，无 tenant_id） */
export interface TenantApiDTO {
  /** 租户 ID（雪花 string） */
  id: string;
  /** 租户名 */
  name: string;
  /** 状态 */
  status: TenantStatus;
  /** 创建时间戳（int64 epoch 秒） */
  created_at: number;
  /** 更新时间戳（int64 epoch 秒） */
  updated_at: number;
}

/** 创建租户请求体（对齐 openapi CreateTenantRequest：name / status 必填） */
export interface CreateTenantRequest {
  name: string;
  status: string;
}

/** 更新租户请求体（对齐 openapi UpdateTenantRequest：全字段可选） */
export interface UpdateTenantRequest {
  name?: string | null;
  status?: string | null;
}
```

### `src/schemas/user.ts`（对齐 openapi `User` / `CreateUserRequest` / `UpdateUserRequest` / `UserRole`）

```typescript
/** 用户角色（对齐 openapi UserRole：静态三角色；兼与 schemas/auth.ts 的 string UserRole 兼容） */
export type UserRole = 'super_admin' | 'tenant_admin' | 'user';

/** 用户响应 DTO（对齐 openapi User；不含 password_hash 等敏感字段） */
export interface UserApiDTO {
  id: string;               // 雪花 string
  tenant_id: string;        // 租户 ID（雪花 string）
  username: string;
  display_name: string | null;
  email: string | null;
  phone: string | null;
  /** 用户组 ID（本期仅展示，无筛选 UI） */
  group_id: string | null;
  role: UserRole;
  status: string;
  created_at: number;       // int64 epoch 秒
  updated_at: number;
}

/** 创建用户请求体（对齐 openapi CreateUserRequest：username/password/role/status 必填） */
export interface CreateUserRequest {
  username: string;
  password: string;
  role: UserRole;
  status: string;
  display_name?: string | null;
  email?: string | null;
  phone?: string | null;
  /** openapi int64，可空（本期不发） */
  group_id?: number | null;
}

/** 更新用户请求体（对齐 openapi UpdateUserRequest：全字段可选；password 传值即改密） */
export interface UpdateUserRequest {
  display_name?: string | null;
  email?: string | null;
  phone?: string | null;
  /** openapi int64，可空 */
  group_id?: number | null;
  /** 传值即改密，留空/undefined 不改 */
  password?: string | null;
  role?: UserRole | null;
  status?: string | null;
}

/** 角色 → 中文标签（页面渲染 / 菜单文本共用；纯常量） */
export const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: '超级管理员',
  tenant_admin: '租户管理员',
  user: '普通用户',
};
```

---

## 调用关系

```
schemas/tenant.ts ──类型──> apis/tenant.ts / services/tenant.ts / pages/tenant（仅取类型）
schemas/user.ts   ──类型──> apis/user.ts / services/user.ts / pages/user / router/menu / RequireRole
```

---

## 设计要点

1. **独立文件、独立域**：租户与用户各一份 schema 文件，与 openapi 的 `tenant`/`user` 域一一对应（对齐 ADR-007/008/009 范式与 ADR-010 §3「独立 schemas」决策），不合并、不复用泛用模板。
2. **`UserRole` 用字面量联合而非 string**：页面需据此做角色 Tag 渲染与菜单显隐，字面量联合可静态收窄；它可赋值给 `schemas/auth.ts` 的 `string UserRole`，无契约冲突（`super_admin`/`tenant_admin`/`user` 都是合法 string）。
3. **`group_id` 只在 DTO 保留、请求体可选**：openapi 中 `User.group_id`（string）与 `CreateUserRequest.group_id`（int64）类型不同，故 DTO 用 string、请求体用 number，各自忠实镜像，不做强统一；本期不接入组筛选。
4. **`ROLE_LABELS` 放叶子**：作为纯常量驻留 schemas（叶子允许纯常量），供页面与菜单共用，避免在多处硬编码中文字符串。
5. **`status` 用 string 起步**：openapi 未约束 status 枚举集合，用 string 承载、页面用 `f-status-tag` 兜底未知值（见 04 步），不前置过度建模。