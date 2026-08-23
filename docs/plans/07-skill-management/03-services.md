# 步骤 3：services/skill.ts

> 文件：`src/services/skill.ts`
> 依赖：[步骤 2](./02-apis.md)（`skillApi`）、`schemas/skill`、`schemas/common`

---

## 目标

提供 `skillService` 编排层：作为 pages 对 apis 的调用介面（架构合规——pages 禁止直接依赖 apis）。无状态、透传 apis，不读写 localStorage。

---

## 模块结构

```
src/
└── services/
    └── skill.ts      [新增] skill 业务编排（依赖 apis/skill + schemas）
```

---

## 核心定义

```ts
const skillService = {
  /** 分页查询列表（透传 apis） */
  list(params?: SkillListParams): Promise<PaginatedResult<SkillApiDTO>> {},
  /** 查询单条详情 */
  getById(id: string): Promise<SkillApiDTO> {},
  /** 删除 skill（软删 + 删文件目录） */
  remove(id: string): Promise<SkillApiDTO> {},
};

export { skillService };
```

---

## 调用关系

```
pages/skill/index.tsx
        │
        ▼
   services/skill.ts ────► apis/skill.ts ────► schemas/skill
```

---

## 设计要点

1. **存在理由 = 架构合规**：`coding-rule.md` / `ARCHITECTURE.md` 白名单规定 pages 只能依赖 `components/services/stores/schemas`，禁止直接 `import apis`。因此加一层无状态 service 透传，对齐 mcp/auth/chat 既有 `services/*.ts` 模式。
2. **纯透传无编排逻辑**：本域无 create 后置刷新、无数据转换，service 仅转发；保持无状态可单测（对齐 `services/mcp.ts`）。
3. **不重复 try-catch**：错误已由 `apis/base.ts` 规范化，service 不捕获网络错误直接向上抛。