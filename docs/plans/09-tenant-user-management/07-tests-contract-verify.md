# 步骤 7：测试 + 契约同步 + 验证

> 文件：`src/test/integration/tenant-service.test.ts`、`src/test/integration/user-service.test.ts`、`src/test/component/tenant/tenant-page.test.tsx`、`src/test/component/user/user-page.test.tsx`、`spec/tenant.md`、`spec/user.md`、`spec/README.md`、`.agents/pipeline.config.yaml`
> 依赖：[01-schemas](./01-schemas.md)-[06](./06-router-menu-permission.md)

---

## 目标

为两页补齐 service 集成测试与组件渲染/交互测试，新增行为契约文档并登记 `spec_mapping`，最后跑类型检查 + 测试 + 自检验证整条链路。

---

## 模块结构

```
src/test/
├── integration/
│   ├── tenant-service.test.ts      新增：透传验证
│   └── user-service.test.ts        新增：透传验证
└── component/
    ├── tenant/tenant-page.test.tsx 新增：列表/空态/新增/编辑/删除
    └── user/user-page.test.tsx     新增：列表/空态/新增/编辑/删除
spec/tenant.md                      新增：租户域契约
spec/user.md                        新增：用户域契约
spec/README.md                      改动：登记两契约
.agents/pipeline.config.yaml        改动：spec_mapping 追加 tenant/user 映射
```

---

## 核心定义

### service 集成测试（透传验证，对齐 `agent-service.test.ts`）

`src/test/integration/tenant-service.test.ts`

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.mock('@/apis/tenant', () => ({ tenantApi: { list: vi.fn(), getById: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() } }));
import { tenantService } from '@/services/tenant';
import { tenantApi } from '@/apis/tenant';
import type { TenantApiDTO } from '@/schemas/tenant';

function makeTenantDto(id = '1'): TenantApiDTO {
  return { id, name: '居间云', status: 'active', created_at: 1700000000, updated_at: 1700000000 };
}

describe('tenantService', () => {
  beforeEach(() => vi.clearAllMocks());
  it('list 透传 tenantApi.list({page,per_page})', async () => {
    const res = { items: [makeTenantDto()], total: 1, page: 1, per_page: 10, total_pages: 1 };
    vi.mocked(tenantApi.list).mockResolvedValue(res);
    await expect(tenantService.list({ page: 1, per_page: 10 })).resolves.toEqual(res);
    expect(tenantApi.list).toHaveBeenCalledWith({ page: 1, per_page: 10 });
  });
  it('getById / create / update / remove 分别透传对应方法', async () => {
    // 依次验证 getById('7')、create(payload)、update('3', payload)、remove('9')
    // 断言参数透传与返回对象
  });
});
```

`src/test/integration/user-service.test.ts`：同构，mock `@/apis/user`，覆盖 `UserApiDTO` 夹具（`role`/`status`/`created_at` 齐全）。

### 组件测试（对齐 `agent-page.test.tsx` 的桩样式）

`src/test/component/tenant/tenant-page.test.tsx`

```typescript
// vi.mock('@/services/tenant', () => ({ tenantService: { list/getById/create/update/remove: vi.fn() } }))
// vi.mock('@douyinfe/semi-ui') 桩：Table 渲染行并触发操作列 render；Button/Typography/Tag/Space/Select/Pagination/Modal/Toast/Form
// vi.mock('@douyinfe/semi-icons') 桩 IconPlus
// vi.mock('@/components/f-status-tag') 桩：渲染 {value}（断言 Tag 文案）
// vi.mock('@/components/f-empty') 桩 FEmpty
// 用例（对齐 agent-page.test.tsx）：
//   挂载后应调 tenantService.list 并渲染租户名
//   列表为空时展示 FEmpty 空态
//   点击「新增」打开 Modal（含新增文案）
//   点击「编辑」打开编辑 Modal
//   点击「删除」弹出 Modal.confirm(title==='删除确认')
```

`src/test/component/user/user-page.test.tsx`：同构 mock `@/services/user`，桩同上；额外断言角色 Tag 渲染（`FStatusTag` 桩收到 `value=role`）与编辑态删除确认。

### 契约文档（行为契约，MUST/SHOULD 中文）

`spec/tenant.md`（对齐既有 mcp.md/skill.md 体例）：

```markdown
# 租户管理契约（src/schemas/tenant.ts / apis/tenant.ts / services/tenant.ts / pages/tenant/）

## 职责
租户为 OpenAPI `tenant` 管理域（仅 `super_admin`）。

## 对外导出（类型）
- `TenantApiDTO`：租户响应 DTO（id/name/status/created_at/updated_at），雪花 id 为 string，时间戳为 int64 秒。
- `CreateTenantRequest`：name/status 必填。
- `UpdateTenantRequest`：name/status 可空。

## 行为约定
- `tenantApi.list` 分页查询，`items` 非数组降级空数组，其余分页字段缺省 0。MUST。
- `getById/create/update/remove` 分别映射 GET/POST/PUT/DELETE `/tenant/{id|create|list}`，返回 `TenantApiDTO`。MUST。
- 权限：create/update/remove 为 `super_admin`，`RequireRole roles=['super_admin']` 生效于路由与菜单。MUST。
- 页面：分页列表 + 新增/编辑共用 Modal+Form + 删除二次确认；status 用 `f-status-tag` 渲染，未知值回退原文。MUST。
```

`spec/user.md`：同样声明 `UserRole`/`UserApiDTO`/`CreateUserRequest`/`UpdateUserRequest`/`ROLE_LABELS`，`userApi` 各方法路径与 `x-auth: admin` 权限，角色 Tag 映射，改密语义（`UpdateUserRequest.password` 传值即改、留空不改）。

### 配置与索引

`Spec README 索引表` 追加两行，`pipeline.config.yaml` `spec_mapping` 追加：

```yaml
spec_mapping:
  # ── 租户管理（ADR-010）──
  - source: "src/schemas/tenant.ts"   contract: "spec/tenant.md"  desc: "租户领域类型契约"
  - source: "src/apis/tenant.ts"      contract: "spec/tenant.md"  desc: "租户接口路径声明契约"
  - source: "src/services/tenant.ts"  contract: "spec/tenant.md"  desc: "租户业务编排契约"
  - source: "src/pages/tenant/"       contract: "spec/tenant.md"  desc: "租户管理页契约"
  # ── 用户管理（ADR-010）──
  - source: "src/schemas/user.ts"     contract: "spec/user.md"    desc: "用户领域类型契约"
  - source: "src/apis/user.ts"        contract: "spec/user.md"    desc: "用户接口路径声明契约"
  - source: "src/services/user.ts"    contract: "spec/user.md"    desc: "用户业务编排契约"
  - source: "src/pages/user/"         contract: "spec/user.md"    desc: "用户管理页契约"
```

---

## 调用关系

```
vitest ──> tenant-service.test.ts / user-service.test.ts   （mock apis，验透传）
vitest ──> tenant-page.test.tsx / user-page.test.tsx        （mock services + Semi UI，验渲染/交互）
selfcheck ──> spec_mapping + spec/*.md 契约同步校验
```

---

## 设计要点

1. **沿用既有测试脚手架**：service 集成测试 mock `apis` 验透传、组件测试 mock `services` + Semi UI 桩（Table 渲染行/触发操作列/Form 桩），与 `agent`/`mcp`/`skill` 测试完全同构，最小心智负担。
2. **契约文档先行再登记映射**：新增 `spec/tenant.md`/`spec/user.md` 并登记 `spec_mapping`，`contract_sync.auto_patch`（已开）会以导出的 `interface/type` 自动补齐缺失条目；类型契约与文档冲突时修代码或按上约定更新契约。
3. **测试归口 `test_dir=src/test`**：测试文件全部落在 `src/test/integration|component`，满足 `test_colocation` 归口与 `test_coverage` 检测（level WARN）。
4. **不额外建泛化测试基类**：两域测试各写各的，避免为两页过度抽象共享测试工具（与既有 mcp/skill/agent 一致）。

## 验收方式
1. `cd fac-ai-panel && npx tsc -b`：类型检查通过，无新增错误。
2. `npx vitest run`：新增 4 个测试文件全绿。
3. `python .agents/skills/facai-selfcheck/scripts/selfcheck.py`：依赖方向、import 风格、错误处理、测试归口、契约同步、编译全通过（domain_rules 无硬编码颜色告警）。
4. 手动：以 `super_admin` 登录可见「租户管理」「用户管理」；`tenant_admin` 仅见「用户管理」且可操作本租户用户，访问 `/tenant` 被重定向；普通用户两入口均不可见。