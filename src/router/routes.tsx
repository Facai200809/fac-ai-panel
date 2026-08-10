// routes 列表，为了不搞懒加载，方便直接引入页面，所以用了 .tsx 文件
import type { RouteObject } from 'react-router-dom';
import { Navigate } from 'react-router-dom';
import LayoutPage from '@/pages/layout';
import ChatPage from '@/pages/chat';
import AgentPage from '@/pages/agent';
import SkillPage from '@/pages/skill';
import McpPage from '@/pages/mcp';
import UserPage from '@/pages/user';
import SettingsPage from '@/pages/settings';

const routes: RouteObject[] = [
  {
    path: '/',
    element: <LayoutPage />,
    children: [
      { index: true, element: <Navigate to="/chat" replace /> },
      { path: 'chat', element: <ChatPage /> },
      { path: 'agent', element: <AgentPage /> },
      { path: 'skill', element: <SkillPage /> },
      { path: 'mcp', element: <McpPage /> },
      { path: 'user', element: <UserPage /> },
      { path: 'settings', element: <SettingsPage /> },
    ],
  },
];

export default routes;
