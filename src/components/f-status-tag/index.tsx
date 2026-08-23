// 通用「状态/角色 → Tag」渲染组件（f- 前缀，基于 Semi Tag）。
// 供租户 / 用户管理页共用，避免每页重复维护 status→text/color 局部函数（对齐 coding-rule §9 复用）。
// 决策依据：ADR-010 §3、docs/plans/09 步骤 04。
// 说明：mcp/agent 页各有页面级 statusText/statusColor 局部函数且不可跨页复用（pages 间禁止依赖），
// 本组件下沉到共享层；本期不回改 mcp/agent 现有实现，后续可再收敛。

import { Tag } from '@douyinfe/semi-ui';
import type { FC } from 'react';

/** Semi Tag 可接受的颜色集合（收窄为字面量联合以匹配 TagColor，对齐 mcp/agent statusColor 做法） */
type TagColor = 'green' | 'red' | 'blue' | 'orange' | 'grey';

/** value → {text, color} 的映射函数签名（外部可注入，缺省用通用状态映射） */
export type StatusTagMapper = (value: string) => { text: string; color: TagColor };

/** 通用状态默认映射：覆盖已知值，未知回退原文 + 灰色（ADR-010 status 未约束 string） */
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

/** 通用「状态/角色 → Tag」渲染（颜色用 Semi-UI 内置，不硬编码色值） */
const FStatusTag: FC<FStatusTagProps> = ({ value, map }) => {
  const { text, color } = (map ?? defaultStatusMapper)(value);
  return <Tag color={color}>{text}</Tag>;
};

export default FStatusTag;
export type { TagColor };
