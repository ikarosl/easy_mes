import { loadWorkspaceEnv, readPort } from '@mes/config';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

loadWorkspaceEnv();

export default defineConfig({
  plugins: [vue()],
  server: {
    host: '0.0.0.0',
    port: readPort('WEB_PORT', 5173),
    strictPort: true,
    proxy: {
      '/api': { target: `http://127.0.0.1:${readPort('APP_PORT', 3000)}`, changeOrigin: true },
    },
  },
});
