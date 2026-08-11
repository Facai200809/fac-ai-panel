import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'
import { semiTheming } from '@douyinfe/semi-vite-plugin';

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    semiTheming({
      theme: '@semi-bot/semi-theme-facai-mas'
    })
  ],
  css: {
    modules: {
      exportGlobals: true,
      localsConvention: "camelCase",
    }
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    // 前端走同源 /api，dev 时由 proxy 转发到后端 http://localhost:8080（消除 CORS）。
    // 生产环境由 nginx 等反向代理同样把 /api 转发到后端。
    proxy: {
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    passWithNoTests: true,
  },
})
