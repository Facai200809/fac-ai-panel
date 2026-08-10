# fac-ai-panel 架构

> 本文件由 `/facai-init` 根据用户描述的模块和依赖关系生成。
> 架构变更时，手动更新本文件并同步 `.agents/pipeline.config.yaml` 的 `architecture` 段。

## 目标

SaaS 智能体工厂配套前端面板，基于 Vite + React + TypeScript + Semi-UI 构建。

## 模块清单

| 模块 | 职责 |
|------|------|
| schemas | 类型定义 / DTO / 请求响应结构，纯类型不含逻辑 |
| apis | axios 封装与接口路径声明，依赖 schemas 描述参数与返回 |
| services | 业务逻辑层，编排 apis 调用与数据转换 |
| stores | Zustand 状态管理，依赖 services 暴露业务能力 |
| components | 通用 UI 组件（f- 前缀），基于 Semi-UI 拼装或改造 |
| pages | 页面组件，组合 components / services / stores 渲染视图 |
| router | 路由配置与菜单生成，依赖 pages |
| assets | 静态资源（字体 / 图片 / 样式 mixin / svg） |

## 依赖方向

> 核心原则：依赖只能往下走（往叶子方向），禁止反向。

分层（数字越小越底层，底层禁止依赖高层）：

```
Layer 0 (叶子)   schemas   assets
Layer 1          apis      components
Layer 2          services
Layer 3          stores
Layer 4          pages
Layer 5          router
```

合法依赖方向（白名单）：

```
apis       → schemas
services   → apis, schemas
stores     → services, schemas
components → schemas
pages      → components, services, stores, schemas
router     → pages
```

禁止的反向依赖（红线）：

```
schemas    → apis / services / stores / components / pages / router   （叶子禁止依赖任何上层）
apis       → services / stores / components / pages / router
services   → stores / components / pages / router
stores     → components / pages / router
components → services / stores / pages / router   （数据由 pages 注入）
pages      → router
```

## 分层约定

- **共享层**：`schemas`（纯类型）与 `assets`（纯资源）为叶子模块，任意上层均可依赖，但它们自身禁止反向依赖任何业务模块。
- **应用层模块间禁互依**：`apis` / `services` / `stores` / `components` / `pages` / `router` 之间只能按白名单单向依赖，禁止平级或反向引用。
- **components 为纯展示层**：通用组件只依赖 `schemas`（取类型）与 Semi-UI，禁止直接依赖 `services` / `stores`，所需数据由 pages 通过 props 注入。
- **stores 不碰 UI**：`stores` 只依赖 `services` + `schemas`，不引用任何组件或页面。

## 文件布局

```
src/
├── apis/          axios 封装 + 接口路径声明（引 schemas 定义的参数/返回）
│   ├── base.ts    axios 实例封装（拦截器、错误规范化）
│   └── chat.ts    chat 领域接口路径声明
├── assets/        静态资源（fonts / imgs / svgs / style mixin）
├── components/    通用组件（f- 前缀，基于 Semi-UI）
│   ├── f-card/
│   └── f-icon/
├── pages/         页面组件（含 layout 布局壳）
│   ├── chat/
│   ├── agent/
│   ├── skill/
│   ├── mcp/
│   ├── user/
│   ├── settings/
│   └── layout/    布局壳（含 menu.tsx 侧边栏视图层数据）
├── router/        路由配置（routes.tsx + base.ts）
├── schemas/       类型定义 / DTO（base / common / chat）
├── services/      业务逻辑层（base / chat）
├── stores/        Zustand 状态管理（base / chat）
└── test/          测试归口目录（unit / component / integration，init 生成约定）
    App.tsx
    main.tsx
    index.css
```

## 源码根目录

`src/`
