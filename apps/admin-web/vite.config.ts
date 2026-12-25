import { loadWorkspaceEnv, readPort } from '@mes/config';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';
import { viteStaticCopy } from 'vite-plugin-static-copy';

loadWorkspaceEnv();

export default defineConfig({
  plugins: [
    vue(),
    viteStaticCopy({
      // 保留 PDF.js 按需读取的资源目录及各自的许可文件。
      targets: ['cmaps', 'standard_fonts', 'iccs', 'wasm', 'LICENSE'].map((name) => ({
        src: `node_modules/pdfjs-dist/${name}`,
        dest: 'pdfjs',
        rename: { stripBase: 2 },
      })),
    }),
  ],
  // 避免首次预览时重新预打包并刷新页面，丢失未保存的技术准备。
  optimizeDeps: { include: ['dxf-parser'], exclude: ['@mlightcad/libredwg-web', 'pdfjs-dist'] },
  worker: { format: 'es' },
  build: {
    rollupOptions: {
      output: {
        // 镜像中的 Nginx 默认只为 .js 设置 JavaScript 类型，模块 Worker 会校验类型。
        assetFileNames: ({ names }) =>
          names.includes('pdf.worker.min.mjs')
            ? 'assets/[name]-[hash].js'
            : 'assets/[name]-[hash][extname]',
      },
    },
  },
  server: {
    host: '0.0.0.0',
    port: readPort('WEB_PORT', 5173),
    strictPort: true,
    proxy: {
      '/api': { target: `http://127.0.0.1:${readPort('APP_PORT', 3000)}`, changeOrigin: true },
    },
  },
});
