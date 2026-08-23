// 角色路由守卫：当前用户角色不在允许集合内则重定向 /（RequireAuth 已保证已登录）。
// 管理路径在 RequireAuth 之内再包一层，职责单一：认证归 RequireAuth、角色授权归 RequireRole。
// 决策依据：ADR-010 §2、docs/plans/09 步骤 06、docs/external/permission-alignment-guide.md。
import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuthStore } from '@/stores/auth';
import type { UserRole } from '@/schemas/user';

interface RequireRoleProps {
  /** 允许访问的角色集合 */
  roles: readonly UserRole[];
  children: React.ReactNode;
}

const RequireRole: React.FC<RequireRoleProps> = ({ roles, children }) => {
  // 角色只从 auth store 的 user.role 读取，不解析 JWT（权限指南二）
  const role = useAuthStore((s) => s.user?.role ?? null);

  // 理论不会走到：外层 RequireAuth 已挡未登录；此处兜底避免空指针
  if (role === null) {
    return <Navigate to="/login" replace />;
  }
  if (!roles.includes(role as UserRole)) {
    // 非授权：重定向首页。后端接口仍会 403 兜底（权限指南五），此守卫是入口层第一道拦截
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
};

export default RequireRole;
