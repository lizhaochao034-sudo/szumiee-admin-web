/**
 * @fileoverview 把 React 应用挂载到 index.html 的根节点，并引入全局基础样式。
 *
 * 入口只创建根、启用 StrictMode 并加载 index.css；主题、语言与路由都在 App.tsx 配置。
 */

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// index.html 中唯一的挂载点是 #root，缺失属于模板损坏，直接断言非空比静默失败更易定位。
// StrictMode 只在开发环境重复执行渲染与 effect，用于提前暴露未清理的副作用。
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
