// routes 列表，为了不搞懒加载，方便直接引入页面，所以用了 .tsx 文件
import type { RouteObject } from 'react-router-dom';
import LayoutPage from '@/pages/layout';
import Home from '@/pages/home';

const routes: RouteObject[] = [
  {
    path: '/',
    element: <LayoutPage />,
    children: [
      { index: true, element: <Home /> },
    ],
  },
];

export default routes;
