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
  test: {
    environment: 'jsdom',
    globals: true,
    passWithNoTests: true,
  },
})
