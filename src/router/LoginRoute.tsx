// /login 反向守卫：已登录访问 /login 时跳回 /，未登录渲染登录页。
// 与 RequireAuth 对称（RequireAuth 守卫受保护页，LoginRoute 守卫登录页）。决策依据：ADR-004 §5。
import { Navigate } from 'react-router-dom';
import LoginPage from '@/pages/login';
import { useAuthStore } from '@/stores/auth';

function LoginRoute() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  return isAuthenticated ? <Navigate to="/" replace /> : <LoginPage />;
}

export default LoginRoute;
