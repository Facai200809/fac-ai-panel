import { RouterProvider } from 'react-router-dom';
import { router } from '@/router/base';
import './App.css';

function App() {
  return <RouterProvider router={router} />;
}

export default App;
