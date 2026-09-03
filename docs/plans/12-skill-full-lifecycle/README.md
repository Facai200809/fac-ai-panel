# 12-skill-full-lifecycle 实现计划

> 依据 [ADR-013（Skill 全生命周期管理）](../../decisions/013-skill-full-lifecycle-mgmt.md)（取代 ADR-008 的「无新增/启停」范围）、`docs/external/openapi.yaml`（`POST /skill/upload`、`PUT /skill/{id}/enable|disable`、`PATCH /skill/{id}/visibility`）
>
> 范围：在 ADR-008 已覆盖的 list/get/delete 基础上，新增 **上传新增 + 启停 + 可见性**。**不做 agent-skill 绑定**（划归 agent 管理域，ADR-009），**不做租户筛选联动**（保留外壳）。

## 目标

把 skill 从「只读 + 删除」升级为**全生命周期管理**：页面新增「上传技能」入口（经 `POST /skill/upload` 本地导入）、`enabled` 由只读 Tag 升级为可交互启停（`enable|disable`）、详情支持可见性编辑（`private | tenant | global`）。数据链路沿用既有 `schemas → apis → services → pages`，无新增依赖库（multipart 用原生 `FormData` + axios，文件选择用 Semi-UI `Upload` 组件）。

验证命令：

```bash
npx tsc -b && npx vitest run && python .agents/skills/facai-selfcheck/scripts/selfcheck.py
```

## 架构总览

最终文件结构（改造既有文件 + 新增 1 个产物分支文件，无新建目录）：

```
src/
├── schemas/
│   └── skill.ts                 [改造] +SkillVisibility / +UploadSkillResponse（纯叶子，仅引用 common 类型）
├── apis/
│   └── skill.ts                 [改造] +upload(FormData) / +setEnabled / +setVisibility（axios 裸返回）
├── services/
│   └── skill.ts                 [改造] skillService 透传新增 upload / setEnabled / setVisibility
├── pages/skill/
│   ├── index.tsx                [改造] 头部「上传」按钮 + 上传弹窗 + enabled Switch + 详情可见性 Select
│   ├── index.module.less        [改造] 上传按钮/弹窗/详情可见性布局样式（kebab-case + Semi token）
│   └── skill-upload-modal.tsx   [新增] SkillUploadModal 上传弹窗组件（pages 私有展示组件）
└── test/
    ├── integration/
    │   └── skill-service.test.ts      [改造] 扩展 upload / setEnabled / setVisibility 用例（mock apis/skill）
    └── component/
        └── skill/
            └── skill-page.test.tsx    [改造] 扩展上传 / 启停 / 可见性交互用例（mock services/skill）
spec/
└── skill.md                     [已同步] ADR-013 阶段已按新范围更新（facai-decision 完成）
```

> 复用决策：项目现有代码中**无任何 `FormData` / `multipart` / upload 先例**（全局 grep 无命中），且 Semi、services 层无相近实现 → 按「复用优先决策树」走**直接新建**分支，无需用户确认。文件选择复用 Semi-UI `Upload` 组件（满足 domain-extra-rule「Semi-UI 优先」红线），仅封装一层页面私有组件。

## 步骤索引

| 步骤 | 文件 | 内容摘要 | 依赖 |
|------|------|----------|------|
| 01 | [01-schemas.md](./01-schemas.md) | `schemas/skill.ts`：新增 `SkillVisibility`、`UploadSkillResponse` | 无 |
| 02 | [02-apis.md](./02-apis.md) | `apis/skill.ts`：新增 `upload`(FormData) / `setEnabled` / `setVisibility` | 01 |
| 03 | [03-services.md](./03-services.md) | `services/skill.ts`：透传新增方法（无状态编排） | 02 |
| 04 | [04-page-upload.md](./04-page-upload.md) | 头部「上传技能」按钮 + `SkillUploadModal`（Semi Upload + description） | 01、03 |
| 05 | [05-page-enable-visibility.md](./05-page-enable-visibility.md) | `enabled` → 可交互 Switch；详情可见性 Select 编辑 | 01、03 |
| 06 | [06-tests-contract-verify.md](./06-tests-contract-verify.md) | 扩展集成 + 组件测试；核对 spec 契约一致；全量 selfcheck | 01-05 |

## 依赖关系图

```
   01 (schemas/skill)
      │
      ▼
   02 (apis/skill)
      │
      ▼
   03 (services/skill)
      │
      ├─────────────┬─────────────┐
      ▼             ▼             ▼
   04 (page-upload)  05 (page-enable-visibility)   【04 与 05 可并行】
      └─────────────┴──────┬──────┘
                           ▼
   06 (tests + contract + verify) ◄── 01-05（汇聚点）
```

- 01→02→03 严格串行（数据层逐层下沉）/**04、05 并行**（独立交互，均只依赖 03）。
- **06 汇聚点**：测试与全量校验依赖全部前置步骤；`spec/skill.md` 已在 ADR-013 阶段先行更新，本步骤仅做一致性核对与 selfcheck。

## 约定

继承 `coding-rule.md` / `domain-extra-rule.md` / `test-rule.md`（同 07 计划的基线，改两项差异）：

- 依赖方向：schemas 叶子零业务依赖；apis → schemas；services → apis/schemas；pages → services/schemas（**禁 pages → apis**）；上传弹窗 `SkillUploadModal` 属 pages 私有展示组件，props 接收回调、由页面注入 `skillService` 数据逻辑
- import：跨模块 `@/`、同模块 `./`；纯类型用 `import type`
- 命名：PascalCase 类型 / camelCase 变量 / UPPER_SNAKE_CASE 常量 / kebab-case 文件名与 less 选择器
- 注释中文，说「为什么」；禁 `as any` / `as unknown as` / `@ts-ignore`；禁 console.log；HTTP 错误由 `apis/base.ts` 统一规范化，业务层不重试
- Semi-UI 优先 + 设计 token；文件选择用 Semi `Upload`（非自造上传控件）
- **本轮差异**：skill 新增上传（multipart `FormData`）、`enabled` 可交互、可见性可编辑——推翻 07 计划「无 create/enable 端点」的旧结论，属 ADR-013 的新范围
- 上传/启停为写操作：`enabled` 翻转前 `Modal.confirm` 二次确认；上传中 loading 防重复提交

## 已知边界（本计划不覆盖）

- agent-skill 绑定/解绑（`/agent/{id}/skill/{skill_id}`）：划归 agent 管理域（ADR-009）
- 租户筛选 Select：保留外壳，本期不联动
- 目录/批量拖拽上传：首版以上传弹窗选择文件为基线
- 加载更多/无限滚动：仅分页