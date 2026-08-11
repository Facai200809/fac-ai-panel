import { RouterProvider } from 'react-router-dom';
import { router } from '@/router/base';
import { useAuthStore } from '@/stores/auth';
import './App.css';

// 模块加载时同步恢复登录态：localStorage API 同步，首屏渲染前 store 即为最终态，
// 避免「刷新瞬间 isAuthenticated=false → RequireAuth 跳 /login」的闪烁。决策依据：ADR-004 §5。
useAuthStore.getState().bootstrap();

function App() {
  return <RouterProvider router={router} />;
}

export default App;
