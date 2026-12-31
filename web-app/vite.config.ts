import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// 海豹办公网页版：独立工程配置。生产部署在 https://seal.xingmasoft.com/office/，开发时 /api 代理到后端。
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  return {
    base: '/office/',
    plugins: [react()],
    server: {
      port: 5180,
      proxy: {
        '/api': {
          target: env.VITE_DEV_API_TARGET || 'http://localhost:3000',
          changeOrigin: true,
        },
      },
    },
    build: {
      outDir: 'dist',
      sourcemap: false,
      chunkSizeWarningLimit: 600,
    },
  };
});