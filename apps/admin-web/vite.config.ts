import { loadWorkspaceEnv, readPort } from '@mes/config';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

loadWorkspaceEnv();

export default defineConfig({
  plugins: [vue()],
  // 首次打开图纸时再发现 Worker 依赖会让开发服务器刷新页面，丢失未保存的技术准备。
  optimizeDeps: { include: ['dxf-parser'] },
  server: {
    host: '0.0.0.0',
    port: readPort('WEB_PORT', 5173),
    strictPort: true,
    proxy: {
      '/api': { target: `http://127.0.0.1:${readPort('APP_PORT', 3000)}`, changeOrigin: true },
    },
  },
});
