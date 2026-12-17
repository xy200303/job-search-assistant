import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        input: {
          index: resolve(import.meta.dirname, 'src/main/index.ts'),
          toolWorkerEntry: resolve(import.meta.dirname, 'src/main/worker/toolWorkerEntry.ts'),
        },
        external: ['node:sqlite', 'ws', 'pdf-parse', 'mammoth', '@modelcontextprotocol/sdk'],
      },
    },
  },
  preload: {
    build: {
      rollupOptions: {
        input: {
          index: resolve(import.meta.dirname, 'src/preload/index.ts'),
        },
      },
    },
  },
  renderer: {
    resolve: {
      alias: {
        '@': resolve(import.meta.dirname, 'src/renderer/src'),
      },
    },
    plugins: [react()],
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('@ant-design/x-markdown') || id.includes('@ant-design/x')) return 'antdx';
            if (id.includes('echarts')) return 'echarts';
            if (id.includes('antd') || id.includes('@ant-design/icons')) return 'antd';
            return undefined;
          },
        },
      },
    },
  },
});
