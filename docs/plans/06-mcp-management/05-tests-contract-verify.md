# 步骤 5：测试 + 契约 + 全量自检

> 文件：`src/test/integration/mcp-service.test.ts`、`src/test/unit/mcp-page.test.tsx`、`spec/mcp.md`、`.agents/pipeline.config.yaml`（spec_mapping）
> 依赖：[步骤 1-4](./01-schemas.md)（全链路）

---

## 目标

为 MCP 管理补齐测试与行为契约，并跑通全量自检：`npx tsc -b`、`npx vitest run`、`selfcheck.py`（含 dependency_direction / contract_sync 等）。

---

## 模块结构

```
src/test/
├── integration/
│   └── mcp-service.test.ts      [新增] 编排层测试（mock apis/mcp）
└── unit/
    └── mcp-page.test.tsx        [新增] 页面渲染 / 交互测试（mock services/mcp）
spec/
└── mcp.md                       [新增] MCP 管理行为契约
.agents/pipeline.config.yaml     [改造] spec_mapping 追加 mcp 相关 source→spec/mcp.md
```

---

## 核心定义

### 测试 1：`src/test/integration/mcp-service.test.ts`

```ts
// mcpService 编排测试：mock apis/mcp，验证透传且不持状态（对齐 auth-service.test.ts 模式）。
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/apis/mcp', () => ({
  mcpApi: { create: vi.fn(), list: vi.fn(), getById: vi.fn(), remove: vi.fn() },
}));

import { mcpService } from '@/services/mcp';
import { mcpApi } from '@/apis/mcp';
import type { McpApiDTO } from '@/schemas/mcp';

function makeDto(): McpApiDTO {
  return {
    id: '1', name: 'n', description: null, endpoint: 'http://x',
    transport: 'http', auth_type: null, enabled: true, status: 'active',
    last_error: null, last_synced_at: null, created_at: 1, updated_at: 1,
  };
}

describe('mcpService', () => {
  beforeEach(() => vi.clearAllMocks());

  it('list 应透传 mcpApi.list', async () => {
    const res = { items: [makeDto()], total: 1, page: 1, per_page: 10, total_pages: 1 };
    vi.mocked(mcpApi.list).mockResolvedValue(res);
    await expect(mcpService.list({ page: 1, per_page: 10 })).resolves.toEqual(res);
    expect(mcpApi.list).toHaveBeenCalledWith({ page: 1, per_page: 10 });
  });

  it('create 应透传 mcpApi.create，且不透传 auth_secret 之外的多余字段', async () => {
    const body = { name: 'n', endpoint: 'e', auth_secret: 'sk' };
    vi.mocked(mcpApi.create).mockResolvedValue(makeDto());
    await mcpService.create(body);
    expect(mcpApi.create).toHaveBeenCalledWith(body);
  });

  it('remove 应透传 mcpApi.remove(id)', async () => {
    vi.mocked(mcpApi.remove).mockResolvedValue(makeDto());
    await mcpService.remove('1');
    expect(mcpApi.remove).toHaveBeenCalledWith('1');
  });
});
```

### 测试 2：`src/test/unit/mcp-page.test.tsx`

```tsx
// 页面行为测试：列表渲染、新增提交、删除确认（mock services/mcp 与 Semi 需要的最小件）。
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('@/services/mcp', () => ({
  mcpService: { list: vi.fn(), create: vi.fn(), remove: vi.fn() },
}));

import McpPage from '@/pages/mcp';
import { mcpService } from '@/services/mcp';

describe('McpPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(mcpService.list).mockResolvedValue({
      items: [{ id: '1', name: '本地库', endpoint: 'http://x', transport: 'http',
        auth_type: null, enabled: true, status: 'active', last_error: null,
        last_synced_at: null, created_at: 1, updated_at: 1 }],
      total: 1, page: 1, per_page: 10, total_pages: 1,
    });
  });

  it('挂载后调用 mcpService.list 并渲染列表', async () => {
    render(<McpPage />);
    await waitFor(() => expect(mcpService.list).toHaveBeenCalled());
    expect(screen.getByText('本地库')).toBeTruthy();
  });

  it('点击「新增」弹出表单并在提交时调用 mcpService.create', async () => {
    render(<McpPage />);
    fireEvent.click(screen.getByText('新增'));
    // 填写必填项
    // ...输入 name / endpoint
    // fireEvent.click(提交)
    await waitFor(() => expect(mcpService.create).toHaveBeenCalled());
  });

  it('删除需二次确认并调用 mcpService.remove', async () => {
    // mock Modal.confirm 的 onOk 直接回调，验证 remove(id) 被调
  });
});
```

### 契约：`spec/mcp.md`（行为契约，facai-contract 语义）

要点：
- MCP server 数据层契约：`schemas/mcp.ts` 类型、`apis/mcp.ts` 路径、`services/mcp.ts` 编排
- `McpApiDTO` 不含 `auth_secret`；create 提交密钥、回显永不带
- `create` 失败即上抛（连接测试失败），页面就地展示错误、不假成功
- 校验后同步 `pipeline.config.yaml` **spec_mapping** 追加：

```yaml
  # ── MCP server 管理（ADR-007）──
  - source: "src/schemas/mcp.ts"
    contract: "spec/mcp.md"
    desc: "MCP server 类型契约"
  - source: "src/apis/mcp.ts"
    contract: "spec/mcp.md"
    desc: "MCP 接口路径声明契约"
  - source: "src/services/mcp.ts"
    contract: "spec/mcp.md"
    desc: "MCP 业务编排契约"
  - source: "src/pages/mcp/"
    contract: "spec/mcp.md"
    desc: "MCP 管理页契约"
```

---

## 调用关系（验证链路）

```
tsc -b ──► 类型编译
vitest ──► mcp-service.test.ts / mcp-page.test.tsx
selfcheck ──► dependency_direction(FAIL) / import_style / contract_sync(auto_patch spec_mapping) / compile
```

---

## 设计要点

1. **测试归口 `src/test/`**：integration 测编排层（mock apis，对齐 auth-service.test.ts）、unit 测页面（mock services，对齐 chat 页面测试模式），不破坏现有测试分层。
2. **契约同步走 facai-contract 语义**：`spec/mcp.md` 为新增契约文件，`pipeline.config.yaml` 的 `spec_mapping` 追加 mcp 的 4 条映射，否则 `contract_sync` 检测会因「源码无契约对应」报警。
3. **selfcheck 是最终闸门**：`npx tsc -b && npx vitest run && selfcheck.py` 全绿才算完成；`dependency_direction` 为 FAIL 级，pages→apis 直连会在此时被拦截。
4. **不引入新依赖**：测试用既有 Vitest + Testing Library，页面 mock 时按需 mock `Modal.confirm` / `Toast` 等 Semi 副作用组件，避免真实弹窗阻塞测试。