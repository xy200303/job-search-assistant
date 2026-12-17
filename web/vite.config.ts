import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': resolve(import.meta.dirname, 'src'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8080',
        changeOrigin: true,
      },
      '/v1': {
        target: 'http://127.0.0.1:8080',
        changeOrigin: true,
        ws: true,
      },
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('@ant-design/pro-components')) return 'pro-components';
          if (id.includes('@ant-design/x-markdown') || id.includes('@ant-design/x')) return 'antdx';
          if (id.includes('echarts')) return 'echarts';
          if (id.includes('antd') || id.includes('@ant-design/icons')) return 'antd';
          return undefined;
        },
      },
    },
  },
});
