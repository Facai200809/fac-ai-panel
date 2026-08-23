// 侧边栏导航菜单配置（layout 视图层数据，非路由结构定义）
import type { ReactNode } from 'react';
import { IconSetting, IconUser, IconBriefcase } from '@douyinfe/semi-icons';
import { IconChat, IconMarkdown, IconToast, IconTransfer } from '@douyinfe/semi-icons-lab';
import type { UserRole } from '@/schemas/user';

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
  { itemKey: '/chat', text: 'Chat-对话', icon: <IconChat size={'large'} /> },
  { itemKey: '/agent', text: 'Agent-智能体', icon: <IconToast size={'large'} /> },
  { itemKey: '/skill', text: 'Skill-技能', icon: <IconMarkdown size={'large'} /> },
  { itemKey: '/mcp', text: 'MCP-拓展工具', icon: <IconTransfer size={'large'} /> },
];

export const OPERATION_ITEMS: MenuItem[] = [
  {
    itemKey: '/tenant',
    text: '租户管理',
    icon: <IconBriefcase />,
    roles: ['super_admin'],
  },
  {
    itemKey: '/user',
    text: '用户管理',
    icon: <IconUser />,
    roles: ['super_admin', 'tenant_admin'],
  },
  { itemKey: '/settings', text: '设置', icon: <IconSetting /> },
];
