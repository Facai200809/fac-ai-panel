# auth 领域行为契约

> 本契约描述 auth 领域（`schemas/auth.ts`、`apis/auth.ts`、`services/auth.ts`、`stores/auth.ts`、`pages/login/`、`router/RequireAuth.tsx`）对外暴露的确定性行为。
> 决策依据见 [decisions/004-user-authentication-jwt.md](../decisions/004-user-authentication-jwt.md)。
> 接口对齐真实后端 openapi（`docs/external/openapi.yaml`）：登录走 `POST /auth/login`，其余接口经 JWT Bearer 鉴权。

## 模块职责

- **schemas/auth.ts**：auth 领域纯类型（用户、登录请求 / 响应），无逻辑无副作用；字段命名遵循后端 `snake_case` 约定。
- **apis/auth.ts**：登录接口路径声明（`POST /auth/login`），入参 / 返回引用 schemas；登录请求**不**带 token（登录前未持有）。
- **services/auth.ts**：业务编排层，调用 apis 做 `login`；错误 `throw new Error` 上抛；**不持有状态**。
- **stores/auth.ts**：Zustand 状态管理，持有 `token` / `user` / `isAuthenticated`（派生）+ 动作 `login` / `logout` / `bootstrap`；token / user 持久化到 `localStorage`；单一真相源。
- **pages/login/index.tsx**：登录页，Semi `Form`（用户名 + 密码），提交调 `useAuthStore.login()`，成功后跳回来源页。
- **router/RequireAuth.tsx**：路由守卫，未登录重定向 `/login`（带 `state.from`），已登录渲染子路由。

## 对外导出（契约标识符）

### schemas

- `UserRole`（type：`string`）—— 对应后端 openapi `UserRole` enum
- `User`（interface：`id` / `tenant_id` / `username` / `role` / `status` / `created_at` / `updated_at` / `display_name?` / `email?` / `phone?` / `group_id?`）—— 不含敏感字段（password）
- `LoginRequest`（interface：`username` / `password`）
- `LoginResponse`（interface：`token` / `expires_in` / `user`）

### apis

- `authApi.login(req: LoginRequest)` → `LoginResponse`（后端裸返回，无包装；登录请求**不**带 Authorization）

### services

- `authService.login(credentials: LoginRequest)`（返回 `LoginResponse`；**不**写 localStorage、**不**改 store——持久化与状态归 store）

### stores

- `useAuthStore`（Zustand hook），状态字段：`token`（`string | null`）/ `user`（`User | null`）/ `isAuthenticated`（派生：`token` 非空）；动作：
  - `login(credentials: LoginRequest)`：调 `authService.login` → 成功写 `localStorage`（`fac_ai_panel_token` / `fac_ai_panel_user`）+ 更新 state；失败 `throw`。
  - `logout()`：清 `localStorage` token / user + 重置 state。
  - `bootstrap()`：启动时从 `localStorage` 同步恢复 `token` / `user`（避免刷新丢失登录态）。

### router

- `RequireAuth`（`React.FC<{ children }>`）：读 `useAuthStore.isAuthenticated`，未登录 `<Navigate to="/login" state={{ from: location }} />`；已登录渲染 `children`。

## 关键行为约定

### token 存储与注入

- **MUST** 登录成功后 `token` + `user` 写入 `localStorage`，key 统一前缀 `fac_ai_panel_`（`fac_ai_panel_token` / `fac_ai_panel_user`）。
- **MUST NOT** 存储 `password` 或其他敏感凭证。
- **MUST** `apis/base.ts` 请求拦截器统一注入：请求发出前读 `localStorage` 的 token，非空则加 `Authorization: Bearer <token>`；为空则不加（登录请求天然无 token）。
- **MUST** 所有受保护接口经同一 axios 实例，业务代码**不**手动传 token。

### 登录态与守卫

- **MUST** `useAuthStore` 为登录态单一真相源；组件经 `useAuthStore` 读 `isAuthenticated` / `user`。
- **MUST** `bootstrap()` 在 `App.tsx` **模块顶层**（非 `useEffect`）同步调用一次，从 `localStorage` 恢复登录态，首次渲染即已恢复，避免刷新闪烁跳登录。
- **MUST** `RequireAuth` 包裹受保护路由（`/`、`/chat` 等）；未登录重定向 `/login` 并带 `state.from`。
- **MUST** 登录页成功后 `navigate(state.from ?? '/')`，回到来源页。
- **SHOULD** 已登录访问 `/login` 时重定向回 `/`（反向守卫）。

### 401 处理

- **MUST** `apis/base.ts` 响应拦截器对 HTTP 401 触发登出：清 `localStorage` token / user + 跳转 `/login`（经 `window.location` 或 auth-store `logout()`）。
- **MUST** 401 后页面不残留半数据态（登出即跳登录）。

### 分层

- **MUST** 依赖方向：`schemas/auth.ts`（叶子）← `apis/auth.ts` ← `services/auth.ts` ← `stores/auth.ts` ← `pages/login/` / `router/RequireAuth.tsx`。
- **MUST NOT** services 持有状态 / 直接读写 `localStorage`（持久化归 store）；services 保持可单测。
- **MUST NOT** schemas import 任何上层（含 Semi-UI）。

### 登录页交互

- **MUST** 登录表单用 Semi `Form`（用户名 + 密码），提交调 `useAuthStore.login()`。
- **MUST** 登录中禁用提交按钮 + loading 态；登录失败显示错误信息（Semi `Toast` / `Banner`）。
- **MUST NOT** 明文展示密码（Semi `Input` type="password"）。

## 边界条件

- **未登录访问受保护页**：`RequireAuth` 重定向 `/login`，登录后回到原页（`state.from`）。
- **token 过期**：下次请求 401 → 拦截器登出跳登录。
- **刷新页面**：`bootstrap()` 从 `localStorage` 同步恢复，登录态保持。
- **登出**：清 `localStorage` + 重置 state，后续请求不再带 token（自然 401 或跳登录）。
- **登录请求本身 401**：用户名 / 密码错误，登录页显示错误，不触发「登出跳转」循环（登录请求在 token 为空时发出，401 仅表示凭证错误）。
- **类型收窄**：禁止 `as any` / `as unknown as` / `@ts-ignore`。

## 未覆盖（留待后续）

- **token 自动续期 / refresh token**：后端支持时再加（当前依赖短期 JWT + 重新登录）。
- **注册 / 找回密码 / 修改密码**：后端 openapi 本批仅 `/auth/login`，其他待补充。
- **多租户 / 角色权限控制（RBAC）**：`User.role` 已建模，具体权限校验（菜单 / 按钮级）留待后续。
- **记住我 / 记住登录态时长选项**：当前默认持久化，后续可加 sessionStorage 选项。
- **第三方登录（OAuth / SSO）**：后端未提供，留待后续。
