# 步骤 4：通用「状态/角色 → Tag」渲染组件（f-status-tag）

> 文件：`src/components/f-status-tag/index.tsx`、`src/components/f-status-tag/index.module.less`
> 依赖：[01-schemas](./01-schemas.md)（仅取 `UserRole` 类型，可选）

---

## 目标

新增一个 `f-` 前缀的通用展示组件：把任意状态 / 角色取值渲染为带颜色的 Semi `Tag`，未知值兜底回退原文。供租户、用户两页共用，避免重复的 `status→text/color` 局部函数。

**复用决策**：mcp/agent 页各有页面级 `statusText/statusColor` 局部函数且不可跨页复用（pages 之间禁止依赖，见 ARCHITECTURE 依赖矩阵）。本组件一次性下沉到 `components/` 共享层，供两个新页共用；本期**不回改** mcp/agent 现有局部实现（避免扩大改动面），后续可再收敛。

---

## 模块结构

```
src/components/f-status-tag/
├── index.tsx          新增：FStatusTag React.FC
└── index.module.less  新增：样式（极小，仅占位/间距；颜色由 Tag 自带）
```

---

## 核心定义

### `src/components/f-status-tag/index.tsx`

```typescript
import { Tag } from '@douyinfe/semi-ui';
import type { FC } from 'react';

/** Semi Tag 可接受的颜色集合（收窄为字面量联合以匹配 TagColor，对齐 mcp/agent statusColor 做法） */
type TagColor = 'green' | 'red' | 'blue' | 'orange' | 'grey';

/** value → {text, color} 的映射函数签名（外部可注入，缺省用通用状态映射） */
export type StatusTagMapper = (value: string) => { text: string; color: TagColor };

/** 通用状态默认映射：覆盖已知值，未知回退原文 + 灰色 */
function defaultStatusMapper(value: string): { text: string; color: TagColor } {
  switch (value) {
    case 'active':
      return { text: '生效中', color: 'green' };
    case 'inactive':
      return { text: '已停用', color: 'grey' };
    case 'suspended':
      return { text: '已冻结', color: 'orange' };
    default:
      return { text: value, color: 'grey' };
  }
}

interface FStatusTagProps {
  /** 状态 / 角色取值 */
  value: string;
  /** 自定义取值 → {text,color} 映射；缺省用 defaultStatusMapper */
  map?: StatusTagMapper;
}

/** 通用「状态/角色 → Tag」渲染（Semi Tag；颜色用 Semi-UI 内置，不硬编码色值） */
const FStatusTag: FC<FStatusTagProps> = ({ value, map }) => {
  const { text, color } = (map ?? defaultStatusMapper)(value);
  return <Tag color={color}>{text}</Tag>;
};

export default FStatusTag;
```

> 若子级样式需要间距（如角色列内并列多 Tag），在 `index.module.less` 加 `.f-status-tag {}` 占位并为容器包裹；本期单 Tag 场景不需额外样式即可满足。

---

## 调用关系

```
pages/tenant ─> <FStatusTag value={row.status} />                  （用默认状态映射）
pages/user   ─> <FStatusTag value={row.status} />                  （默认映射）
             └> <FStatusTag value={row.role} map={roleMapper} />   （注入 ROLE_LABELS + 角色色）
```

角色映射由页面侧提供（依赖 `schemas/user.ts` 的 `ROLE_LABELS`）：

```typescript
const roleMapper = (role: string): { text: string; color: 'blue' | 'green' | 'grey' } => {
  switch (role) {
    case 'super_admin': return { text: ROLE_LABELS.super_admin, color: 'red' };
    case 'tenant_admin': return { text: ROLE_LABELS.tenant_admin, color: 'blue' };
    case 'user': return { text: ROLE_LABELS.user, color: 'green' };
    default: return { text: role, color: 'grey' };
  }
};
```

---

## 设计要点

1. **通用组件下沉共享层**：`components/` 依赖矩阵只允许指向 `schemas` 与 Semi-UI，本组件满足；复用面覆盖两个新页，避免在新页复制 mcp/agent 的局部函数（coding-rule §9「严禁复读粘贴」）。
2. **`map` 注入而非枚举内聚**：`FStatusTag` 只管「取值→Tag」，具体文案/色板由调用方决定——租户/用户共用默认状态映射，用户角色由页面注入专属映射。组件保持通用的同时不把领域文案写死进组件。
3. **未知值兜底回退原文**：对齐 ADR-010「status 未约束 string、未知回退」，避免出现不可读的空 Tag。
4. **颜色只用 Semi-UI 内置 Tag 色**：不出现硬编码 hex，满足 `domain-extra-rule` 的 token 红线。