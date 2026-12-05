/** 配置 React 构建插件与开发服务器的管理员 API 代理。 */

import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// 本地开发时把浏览器同源请求转发到管理员 API。
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': { target: process.env.ADMIN_API_PROXY_TARGET ?? 'http://127.0.0.1:8001', changeOrigin: false, secure: false } } },
})
