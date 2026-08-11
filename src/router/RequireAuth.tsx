// 路由守卫：未登录重定向 /login 并带 state.from（登录后回原页）；已登录渲染 children。
// 受保护路由在路由表外包一层 <RequireAuth>。决策依据：ADR-004 §5、spec/auth.md。
import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '@/stores/auth';

interface RequireAuthProps {
  children: React.ReactNode;
}

interface RedirectState {
  from: string;
}

const RequireAuth: React.FC<RequireAuthProps> = ({ children }) => {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const location = useLocation();

  if (!isAuthenticated) {
    // 记录来源路径（含 query），登录页 navigate(state.from ?? '/')
    const state: RedirectState = { from: location.pathname + location.search };
    return <Navigate to="/login" state={state} replace />;
  }
  return <>{children}</>;
};

export default RequireAuth;
