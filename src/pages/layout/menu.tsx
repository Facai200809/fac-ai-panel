// 侧边栏导航菜单配置（layout 视图层数据，非路由结构定义）
import type { ReactNode } from 'react';
import { IconFlowChartStroked, IconUserListStroked, IconSettingStroked, IconUserStroked } from '@douyinfe/semi-icons';
import type { UserRole } from '@/schemas/user';
import FChatIcon from '@/components/f-icon/FChatIcon';
import FAgentIcon from '@/components/f-icon/FAgentIcon';
import { FMcpIcon, FSkillIcon } from '@/components/f-icon';
import FMdIcon from '@/components/f-icon/FMdIcon';
import FLlmManageIcon from '@/components/f-icon/FLlmManageIcon copy';

export interface MenuItem {
  itemKey: string;
  text: string;
  icon?: ReactNode;
  /**
   * 可选：限定可见的角色；缺省则所有已登录用户可见（业务能力强约束见权限指南三-B）。
   * 权限语义与后端 x-auth 对齐（ADR-010 §2）：/tenant 仅 super_admin；/user 需 admin。
   */
  roles?: readonly UserRole[];
}

export const PAGE_ITEMS: MenuItem[] = [
  { itemKey: '/chat', text: 'Chat-对话', icon: <FChatIcon bold={0.3} size='large' /> },
  { itemKey: '/agent', text: 'Agent-智能体', icon: <FAgentIcon bold={0.3} size='large' /> },
  { itemKey: '/skill', text: 'Skill-技能', icon: <FSkillIcon bold={0.1} size='large' /> },
  { itemKey: '/kb', text: '知识库', icon: <FMdIcon size='large' /> },
  { itemKey: '/mcp', text: 'MCP-拓展工具', icon: <FMcpIcon bold={0.2} size='large' /> },
  {
    itemKey: '/tenant',
    text: '租户管理',
    icon: <IconFlowChartStroked size='large' />,
    roles: ['super_admin'],
  },
  {
    itemKey: '/user',
    text: '用户管理',
    icon: <IconUserListStroked size='large' />,
    roles: ['super_admin', 'tenant_admin'],
  },
  {
    itemKey: '/model',
    text: '模型管理',
    icon: <FLlmManageIcon bold={0.2} size='large' />,
    roles: ['super_admin'],
  },
];

export const OPERATION_ITEMS: MenuItem[] = [
  { itemKey: '/mine', text: '个人中心', icon: <IconUserStroked /> },
  { itemKey: '/settings', text: '设置', icon: <IconSettingStroked /> },
];
