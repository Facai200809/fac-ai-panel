# 步骤 2：apis/skill.ts

> 文件：`src/apis/skill.ts`
> 依赖：[步骤 1](./01-schemas.md)（`SkillApiDTO`）、`schemas/common`（`PaginatedResult`）

---

## 目标

声明 skill 的接口路径与函数签名：分页列表 / 详情 / 删除。经 axios、后端裸返回。**不提供 create/enable/disable**（openapi 无这些端点）。

---

## 模块结构

```
src/
└── apis/
    └── skill.ts      [新增] skill 接口路径声明（依赖 schemas/skill + schemas/common + ./base）
```

---

## 核心定义

```ts
const SKILL_PATHS = {
  list: '/skill/list',
  one: (id: string) => `/skill/${id}`,
} as const;

interface SkillListParams {
  /** 页码（从 1 开始，与项目既有约定一致） */
  page?: number;
  /** 每页数量 */
  per_page?: number;
}

const skillApi = {
  /** 分页查询列表（GET /skill/list，返回 PaginatedResult<SkillApiDTO>） */
  list(params?: SkillListParams): Promise<PaginatedResult<SkillApiDTO>> {
    // items 非数组时降级为空数组（对齐 mcp.ts / message.ts 防御模式）
  },
  /** 查询单条详情（GET /skill/{id}，返回 SkillApiDTO） */
  getById(id: string): Promise<SkillApiDTO> {},
  /** 删除（DELETE /skill/{id}：软删 + 删文件目录，返回被删对象） */
  remove(id: string): Promise<SkillApiDTO> {},
};

export { skillApi, SKILL_PATHS };
export type { SkillListParams };
```

---

## 调用关系

```
schemas/skill.ts   schemas/common.ts
         │                │
         ▼                ▼
        apis/skill.ts ────► http（apis/base.ts：base URL / JWT / 401 / 错误规范化）
```

---

## 设计要点

1. **只暴露 list / getById / remove**：忠实镜像 openapi skill 端点，不补 create/enable（避免假交互，ADR-008 理由#3）。
2. **分页守卫**：`list()` 对返回 `items` 做 `Array.isArray` 防御，非数组降级空数组、缺省字段 `?? 0`——对齐 mcp.ts（ADR-007）与 message.ts 既有防御模式，防脏数据崩溃。
3. **错误统一走拦截器**：不在此 try-catch 网络错误，`4xx/5xx` 由 `apis/base.ts` 规范化为 `Error` 上抛（ADR-003 / coding-rule §3）。
4. **字段 snake_case 直连**：命名与返回结构直接对齐后端，不做映射（ADR-003）。