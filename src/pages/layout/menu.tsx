// 侧边栏导航菜单配置（layout 视图层数据，非路由结构定义）
import type { ReactNode } from 'react';
import { IconSetting, IconUser } from '@douyinfe/semi-icons';
import { IconChat, IconMarkdown, IconToast, IconTransfer } from '@douyinfe/semi-icons-lab';

export interface MenuItem {
  itemKey: string;
  text: string;
  icon?: ReactNode;
}

export const PAGE_ITEMS: MenuItem[] = [
  { itemKey: '/chat', text: 'Chat-对话', icon: <IconChat size={'large'} /> },
  { itemKey: '/agent', text: 'Agent-智能体', icon: <IconToast size={'large'} /> },
  { itemKey: '/skill', text: 'Skill-技能', icon: <IconMarkdown size={'large'} /> },
  { itemKey: '/mcp', text: 'MCP-拓展工具', icon: <IconTransfer size={'large'} /> },
];

export const OPERATION_ITEMS: MenuItem[] = [
  { itemKey: '/user', text: '用户', icon: <IconUser /> },
  { itemKey: '/settings', text: '设置', icon: <IconSetting /> },
];
