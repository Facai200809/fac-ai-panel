# 步骤 06：测试扩展 + 契约核对 + 全量验证

> 文件：`src/test/integration/skill-service.test.ts`、`src/test/component/skill/skill-page.test.tsx`
> 依赖：[01-schemas](01-schemas.md)、[02-apis](02-apis.md)、[03-services](03-services.md)、[04-page-upload](04-page-upload.md)、[05-page-enable-visibility](05-page-enable-visibility.md)

---

## 目标

为新增的 `upload` / `setEnabled` / `setVisibility` 补齐集成与组件测试（在既有 skill 测试文件上扩展，不新建文件），核对 `spec/skill.md` 契约与实现一致（契约已在 ADR-013/facai-decision 阶段更新），最后跑 `tsc -b` + `vitest` + `selfcheck` 全绿。

---

## 模块结构

```
src/test/integration/skill-service.test.ts   [改造]
├── （既有 list / getById / remove 用例，保留）
└── + upload / setEnabled / setVisibility 用例（mock @/apis/skill 的 skillApi）

src/test/component/skill/skill-page.test.tsx [改造]
├── （既有页面渲染 / 详情 / 删除用例，保留）
└── + 上传按钮/弹窗 / enabled 开关确认 / 可见性 Select 用例（mock @/services/skill 的 skillService）
```

---

## 核心定义（测试要点，伪代码风格）

```ts
// integration/skill-service.test.ts 扩展
describe('skillService.upload', () => {
  // mock: vi.mock('@/apis/skill', ...)，skillApi.upload 返回 {name, description, file_count}
  // 断言：upload(files, 'desc') 透传 skillApi.upload(files, 'desc')，返回解包装 UploadSkillResponse
});

describe('skillService.setEnabled', () => {
  // 断言：setEnabled(id, true) → skillApi.setEnabled(id, true)；false → skillApi.setEnabled(id, false)
});

describe('skillService.setVisibility', () => {
  // 断言：setVisibility(id, 'tenant') → skillApi.setVisibility(id, 'tenant')，返回 SkillApiDTO
});
```

```tsx
// component/skill/skill-page.test.tsx 扩展
// mock: vi.mock('@/services/skill', ...)，skillService.upload/setEnabled/setVisibility resolve SkillApiDTO
describe('skill 页 - 上传', () => {
  it('点击「上传技能」应弹出上传弹窗', () => { /* render; 点按按钮; 断言 Modal 可见 */ });
  it('缺少 SKILL.md 时阻止提交并提示', () => { /* 上传不含 SKILL.md 的文件列表; 断言错误提示 */ });
  it('含 SKILL.md 提交后调用 skillService.upload 并刷新', () => { /* 断言被调用 + Toast */ });
});
describe('skill 页 - 启停', () => {
  it('翻转 enabled 开关应先弹确认，确认后调用 setEnabled', () => { /* Modal.confirm mock onOk; 断言 setEnabled 调用 */ });
});
describe('skill 页 - 可见性', () => {
  it('详情选择可见性应调用 setVisibility 并刷新详情', () => { /* 打开详情; 选 value; 断言 setVisibility + 展示更新 */ });
});
```

---

## 契约核对

- **`spec/skill.md` 已在本计划之前更新**（facai-decision/ADR-013 阶段）：新增 `UploadSkillResponse`、`skillApi.upload/setEnabled/setVisibility`、`enabled` 可交互、可见性编辑约定（MUST 项），已从「MUST NOT create/enable」反转为「MUST 提供 upload/启停/可见性」。本步骤**只需核对**实现与契约标识符一致，不重复改写。
- **pipeline `spec_mapping`**：`src/schemas/skill.ts`、`src/apis/skill.ts`、`src/services/skill.ts`、`src/pages/skill/` 均已映射到 `spec/skill.md`，无需新增映射。
- **selfcheck `contract_sync`（auto_patch: true）**：以 `export const/type` 标识符比对契约；新增 `SkillVisibility` / `UploadSkillResponse` 均为 `export type/interface`，`UploadSkillResponse` 已被 spec 记录，`SkillVisibility` 若 spec 未单列需确认（spec 已列 `Visible`/可见性语义，实施时核对措辞一致）。

---

## 验证命令

```bash
npx tsc -b                                             # 类型全绿
npx vitest run                                         # 全量用例通过（含既有 skill 用例，共 29 文件 258+ 用例基线）
python .agents/skills/facai-selfcheck/scripts/selfcheck.py   # 无 FAIL；仅预期 WARN 可接受
```

## 验收确认（实现完成后逐条勾选）

- [ ] `SkillVisibility` / `UploadSkillResponse` 已在 `schemas/skill.ts` 导出，`SkillApiDTO.enabled` 注释已更新为 ADR-013 语义
- [ ] `skillApi.upload`（FormData）/ `setEnabled` / `setVisibility` 按 openapi 路径与 body 实现；`skillService` 透传
- [ ] 页面头部有「上传技能」入口，弹窗可多选文件、必含 `SKILL.md`、成功刷新
- [ ] `enabled` 为可交互 Switch（二次确认），详情可见性可用 Select 编辑并刷新
- [ ] 新增用例通过；`tsc -b`、`vitest run`、`selfcheck` 全绿（无 FAIL）
- [ ] `spec/skill.md` 与实现一致（标识符对齐），`spec_mapping` 无需改动