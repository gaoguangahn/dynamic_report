/** 配置本机前端开发与预览代理；页面统一使用相对 API 路径连接独立后端。 */
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const proxy = {
    '/api': { target: env.REPORT_API_TARGET || 'http://127.0.0.1:7001', changeOrigin: true },
  };
  return {
    // 同一份 dist 可直接发布到站点根目录或任意 Nginx 子目录。
    base: './',
    plugins: [react()],
    build: { rolldownOptions: { input: {
      main: fileURLToPath(new URL('./index.html', import.meta.url)),
      reportPreview: fileURLToPath(new URL('./report-preview.html', import.meta.url)),
    } } },
    server: { port: 5173, proxy },
    preview: { port: 4173, proxy },
  };
});
