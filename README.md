# FacAI Panel — 智能体工厂 Web 面板

[FacAI 智能体工厂](#)（Rust 后端 `fac-ai-rs`）的配套 Web 前端：Agent 对话工作台与管理控制台，基于 **Vite + React 19 + TypeScript + Semi-UI**。

## 核心功能

- **Agent 对话工作台** — 对话组件封装（`f-ai-chat`）：流式输出渲染、消息 / 会话管理、对话产物预览（`pptx-wasm` / `jit-viewer` 浏览器端渲染生成文件）
- **Agent 管控** — Agent 定义 / Skill / MCP 的查看与配置，LLM 资源与租户管理入口
- **布局与路由** — 侧边栏菜单 + 页面级路由（`router` 统一生成），登录态恢复与错误规范化

## 技术栈

| 领域 | 技术 |
|------|------|
| 构建 | Vite |
| 框架 | React 19 + TypeScript |
| UI | Semi-UI（`@douyinfe/semi-ui` + 自定义主题包） |
| 状态管理 | Zustand |
| HTTP | axios（统一拦截器与错误规范化） |
| 文件预览 | pptx-wasm / jit-viewer / fflate |
| 测试 | vitest + Testing Library（jsdom） |

## 分层架构

```
Layer 0 (叶子)   schemas   assets
Layer 1          apis      components
Layer 2          services
Layer 3          stores
Layer 4          pages
Layer 5          router
```

依赖只能往下走（往叶子方向），禁止反向：

```
apis       → schemas
services   → apis, schemas
stores     → services, schemas
components → schemas（纯展示层，数据由 pages 注入，禁碰 services / stores）
pages      → components, services, stores, schemas
router     → pages
```

- **schemas** 为纯类型叶子（DTO / 请求响应结构），不含逻辑
- **stores 不碰 UI**：只依赖 services + schemas
- **components 纯展示**：基于 Semi-UI 拼装（`f-` 前缀），所需数据由 pages 通过 props 注入

## 目录结构

```
src/
├── apis/          axios 封装 + 接口路径声明
├── schemas/       类型定义 / DTO（叶子）
├── services/      业务逻辑层（编排 apis 与数据转换）
├── stores/        Zustand 状态管理
├── components/    通用组件（f- 前缀，基于 Semi-UI）
├── pages/         页面组件（chat / agent / skill / mcp / user / settings / layout）
├── router/        路由配置与菜单生成
├── assets/        静态资源（叶子）
└── test/          测试归口（unit / component / integration）
```

## 快速开始

```bash
yarn install          # 安装依赖（Yarn Berry）
yarn dev              # 开发服务器
yarn build            # 类型检查 + 构建
yarn lint             # ESLint
yarn test             # vitest 单测
```

> 后端对接 `fac-ai-rs` 网关（axum + JWT），接口层由 `apis/base.ts` 统一封装。

## 相关文档

| 文档 | 内容 |
|------|------|
| [ARCHITECTURE.md](./ARCHITECTURE.md) | 分层边界与依赖白名单 |
| [spec/](./spec/) | 前后端行为契约 |
| [decisions/](./decisions/) | 决策存档（ADR） |
