# 004-user-authentication-jwt

- 状态：Accepted
- 日期：2026-08-11

## 背景与问题

项目此前无认证体系——所有接口假设匿名可访问。真实后端 openapi（`docs/external/openapi.yaml`）落地后，除 `POST /auth/login` 外，**所有接口均需 JWT Bearer 鉴权**（`Authorization: Bearer <token>`，401 表示未授权 / token 失效）。需要决策：

1. token 存哪（localStorage / sessionStorage / cookie / 内存）；
2. token 如何注入请求（axios 拦截器统一注入 vs 每次手动传）；
3. 未登录 / token 失效时如何引导（路由守卫 + 401 拦截）；
4. 登录态如何暴露给组件（store / context / hook）；
5. threadId 与 token 的关系（HttpAgent 的流式请求如何带 token）。

项目约束不变：依赖只往下走、Semi-UI 优先。

## 决策

### 1. token 存储：localStorage（持久化登录）

登录成功后，`token` + `user` 写入 `localStorage`（key 前缀统一 `fac_ai_panel_`，如 `fac_ai_panel_token` / `fac_ai_panel_user`）。

- 持久化跨刷新 / 重开标签登录态，符合「记住登录」的常规预期。
- 不用 sessionStorage（关标签即登出，体验差）、不用 cookie（后端是 JWT Bearer 不是 cookie session，前端无需 CSRF 处理）。
- 敏感字段（password）**不**存储；`user` 仅存公开字段（id / username / role / display_name 等，对应 `LoginResponse.user`）。

### 2. token 注入：axios 请求拦截器统一注入

`apis/base.ts` 新增请求拦截器：若 `localStorage` 有 token，自动给请求头加 `Authorization: Bearer <token>`；无 token 则不加（登录请求本身不需要）。所有业务接口经同一 axios 实例，**无需**各 api 手动传 token。

### 3. 401 处理：响应拦截器触发登出 + 跳登录

`apis/base.ts` 响应拦截器：HTTP 401 → 清除 `localStorage` 的 token / user → 触发跳转登录页（经 auth-store 的 `logout()` 或直接 `window.location` 到 `/login`）。避免 token 过期后页面停在半数据态。

### 4. 登录态：Zustand `useAuthStore`（单一真相源）

新增 `stores/auth.ts`（`useAuthStore`）：持有 `token` / `user` / `isAuthenticated`（派生：token 非空）+ 动作 `login(credentials)` / `logout()` / `bootstrap()`（启动时从 localStorage 恢复）。

- 组件通过 `useAuthStore` 读登录态与当前用户（驱动头像 / 用户名 / 登出按钮）。
- services/auth.ts 只做 `POST /auth/login` 调用，**不**持有状态；store 负责 token 持久化与状态管理。
- 分层：`schemas/auth.ts`（类型）→ `apis/auth.ts`（路径）→ `services/auth.ts`（HTTP 编排）→ `stores/auth.ts`（状态 + 持久化）→ pages（消费）。

### 5. 路由守卫：RequireAuth 组件包裹受保护路由

新增 `router/RequireAuth.tsx`：读 `useAuthStore.isAuthenticated`，未登录则 `<Navigate to="/login" state={{ from }} />`；已登录渲染子路由。`/login` 反向守卫（已登录访问 `/login` 跳回 `/`）。

- 受保护路由（`/`、`/chat` 等）在路由表外层包 `<RequireAuth>`；`/login` 不包。
- `bootstrap()` 在 `App.tsx` 挂载时调用一次，从 localStorage 恢复登录态后再渲染路由（避免刷新闪烁跳登录）。

### 6. 登录页：Semi Form，成功后跳回来源页

`pages/login/index.tsx`：Semi `Form`（用户名 + 密码），提交调 `useAuthStore.login()`；成功后 `navigate(from ?? '/')`，`from` 来自 RequireAuth 写入的 `location.state`。

### 7. 流式请求鉴权：HttpAgent 由 FAiChat / fetch 层透传 token

`POST /chat`（ag-ui 流式）鉴权：

- `HttpAgent` 构造时通过 `headers` 选项注入 `Authorization: Bearer <token>`（token 由 pages 从 auth-store 取，注入 `createAgent` 调用）。
- `chatService.createAgent(conversationId, token)` 新增 token 参数；pages 调用时从 `useAuthStore.token` 读取。
- services 层不直接读 auth-store（保持 services 无状态、可单测），token 由调用方注入。

### 备选方案对比

| 方案 | 优点 | 缺点 | 是否采纳 |
|------|------|------|----------|
| **A. localStorage + axios 拦截器 + Zustand store + RequireAuth** | 持久化登录；集中注入；守卫清晰；与项目既有分层一致 | localStorage 有 XSS 风险（见负面后果） | ✅ |
| B. sessionStorage | 关标签即登出更安全 | 体验差（刷新 / 重开即登出）；不符合常规预期 | ❌ |
| C. httpOnly cookie | 抗 XSS 窃取 | 后端是 JWT Bearer 非 cookie session；需后端改造；前端读不到 token 无法注入流式请求 | ❌ |
| D. 内存变量（不持久化） | 最抗 XSS | 刷新即登出；流式请求取 token 要层层透传 | ❌ |
| E. 每次调用 api 手动传 token | 显式 | 全项目散落；易漏 | ❌（拦截器统一注入） |

## 理由

1. **localStorage 平衡体验与复杂度**：JWT Bearer 是无状态 token，前端持有即可；持久化登录是 B 端管理后台的基线预期。XSS 风险通过既有 CSP / 输入转义 / Semi 组件受控渲染缓解，不单为 token 选 sessionStorage 牺牲体验。
2. **拦截器统一注入避免散落**：所有业务请求经同一 axios 实例，一处注入全局生效；登录请求天然无 token（登录前 localStorage 为空），无需特判。
3. **Zustand 单一真相源**：token / user / isAuthenticated 集中在 auth-store，组件订阅派生值；避免「localStorage 直读」散落各组件导致状态不一致。store 启动 bootstrap 从 localStorage 恢复，刷新即就绪。
4. **RequireAuth 守卫声明式**：路由表一眼可见哪些路由受保护；未登录跳转带 `state.from`，登录后回到原页，体验顺滑。
5. **services 不读 store 保持纯净**：token 由调用方（pages）注入 services，services 保持无状态 / 可单测；与「services 不持有 UI 状态」既有原则一致。
6. **流式鉴权显式透传**：HttpAgent 不走 axios（fetch + SSE），需单独注入 header；pages 从 store 取 token 传给 createAgent，链路清晰，不引入「agent 自动读 store」的隐式依赖。

## 正面后果

- 项目获得完整认证闭环（登录 → 持久化 → 守卫 → 401 自动登出 → 流式鉴权）。
- 所有受保护接口自动带 token，业务代码无感知。
- 登录态单一真相源（auth-store），组件消费一致。
- 路由守卫集中声明，新增受保护路由只需在表内包一层。

## 负面后果与缓解

- **localStorage 的 XSS 风险**：→ 缓解：token 是短期 JWT（`expires_in` 由后端控制）；敏感字段（password）不存储；后续可加 token 自动续期 / 短期 token + 刷新机制（后端支持时）。生产环境配合 CSP 限制脚本来源。
- **token 过期后页面半数据态**：→ 缓解：401 拦截器立即清登录态 + 跳登录，用户不会停在过期态；agent run 中途 token 失效由 ag-ui 错误事件处理（FAiChat 内部 status=failed）。
- **刷新瞬间未 bootstrap 完成可能闪跳**：→ 缓解：App 挂载同步读 localStorage（同步 API）初始化 store 默认值，bootstrap 同步完成；或路由渲染前用 `useAuthStore.bootstrap()` 同步返回，避免异步窗口。
- **HttpAgent 鉴权与 axios 不统一**：→ 缓解：token 来源同一 store，只是注入点不同（axios 拦截器 vs agent headers）；pages 是唯一汇聚点，维护成本可控。

## 修订记录

| 日期 | 变更摘要 |
|------|----------|
| 2026-08-11 | 初次建档：引入 JWT 认证体系（localStorage + axios 拦截器 + Zustand auth-store + RequireAuth 守卫 + 登录页 + 流式鉴权） |
