// 侧边栏导航菜单配置（layout 视图层数据，非路由结构定义）
import type { ReactNode } from 'react';
import { IconHome, IconSetting } from '@douyinfe/semi-icons';

export interface MenuItem {
  itemKey: string;
  text: string;
  icon?: ReactNode;
}

export const MENU_ITEMS: MenuItem[] = [
  { itemKey: '/', text: '首页', icon: <IconHome /> },
  { itemKey: '/settings', text: '设置', icon: <IconSetting /> },
];
