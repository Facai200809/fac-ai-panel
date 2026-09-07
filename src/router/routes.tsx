// routes 列表，为了不搞懒加载，方便直接引入页面，所以用了 .tsx 文件
// 受保护路由经 <RequireAuth> 包裹；/login 反向守卫（已登录跳 /，组件见 LoginRoute.tsx）。决策依据：ADR-004 §5。
import type { RouteObject } from 'react-router-dom';
import { Navigate } from 'react-router-dom';
import LayoutPage from '@/pages/layout';
import ChatPage from '@/pages/chat';
import AgentPage from '@/pages/agent';
import SkillPage from '@/pages/skill';
import McpPage from '@/pages/mcp';
import TenantPage from '@/pages/tenant';
import UserPage from '@/pages/user';
import ModelPage from '@/pages/model';
import SettingsPage from '@/pages/settings';
import LoginRoute from './LoginRoute';
import RequireAuth from './RequireAuth';
import RequireRole from './RequireRole';
import MinePage from '@/pages/mine';

const routes: RouteObject[] = [
  {
    path: '/login',
    element: <LoginRoute />,
  },
  {
    path: '/',
    element: (
      <RequireAuth>
        <LayoutPage />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <Navigate to="/chat" replace /> },
      { path: 'chat', element: <ChatPage /> },
      { path: 'agent', element: <AgentPage /> },
      { path: 'skill', element: <SkillPage /> },
      { path: 'mcp', element: <McpPage /> },
      {
        path: 'tenant',
        element: (
          <RequireRole roles={['super_admin']}>
            <TenantPage />
          </RequireRole>
        ),
      },
      {
        path: 'user',
        element: (
          <RequireRole roles={['super_admin', 'tenant_admin']}>
            <UserPage />
          </RequireRole>
        ),
      },
      {
        path: 'mine',
        element: (
          <RequireRole roles={['super_admin', 'tenant_admin']}>
            <MinePage />
          </RequireRole>
        ),
      },
      {
        path: 'model',
        element: (
          <RequireRole roles={['super_admin']}>
            <ModelPage />
          </RequireRole>
        ),
      },
      { path: 'settings', element: <SettingsPage /> },
    ],
  },
];

export default routes;
