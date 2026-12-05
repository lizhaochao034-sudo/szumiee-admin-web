/**
 * @fileoverview 注册公开登录路由、会话保护边界与后台各栏目的路由表。
 *
 * 根路径和 /login 都渲染 LoginPage，登录成功后统一跳转到 navigation.ts 的 dashboardPath。
 * RequireAdmin 包住 AdminLayout，只有 GET /api/auth/me 校验通过的会话才能进入后台框架。
 * 尚未接入正文的栏目由 adminPages 生成 AdminPageHeading 占位页，未匹配地址落到 AdminNotFound。
 * 学习工作区通过 loadLearningRoute 懒加载，登录页不会下载这部分代码。
 */

import { createBrowserRouter, createRoutesFromElements, Navigate, Route } from 'react-router'
import LoginPage from '../features/auth/LoginPage'
import RequireAdmin from '../features/auth/RequireAdmin'
import AdminLayout from '../layouts/admin/AdminLayout'
import DashboardPage from '../pages/dashboard/DashboardPage'
import { AdminPageHeading, AdminNotFound } from '../pages/AdminPageHeading'
import { adminPages, dashboardPath, demoLearningPath, learningPath, learningProgressPath, learningStudentPath, sharedLearningPath } from './navigation'

/**
 * 懒加载学习管理工作区，并转换成 React Router 需要的路由描述。
 *
 * 学习路线 learningPath 和共享入口 sharedLearningPath 传入同一个函数，第二次导航直接
 * 命中模块缓存，工作区因此只下载和求值一次；登录页渲染时不会调用本函数。
 *
 * @returns 含 Component 字段的路由描述，交由 React Router 挂载。
 * @throws 动态模块下载或执行失败时抛出，由路由层错误边界接管。
 */
async function loadLearningRoute() {
  const { default: Component } = await import('../pages/learning/SharedLearningWorkspace')
  return { Component }
}

/**
 * 后台浏览器路由表，按“公开登录 → 会话守卫 → 后台框架 → 栏目页”的层级嵌套。
 *
 * index 和 /login 位于 RequireAdmin 之外，未登录也能渲染；守卫之下先挂 AdminLayout，
 * 让所有受保护页面共用侧栏与顶栏。demoLearningPath 只做 replace 重定向，浏览器历史中
 * 不保留演示地址。占位页由 adminPages 生成，已实现栏目已单独声明，
 * 需要从循环中排除以免同一路径注册两次。通配路由只在后台框架内兜底，404 页面因此也带
 * 后台外壳；React Router 按路径具体程度匹配，不依赖这里的声明顺序。
 */
export const router = createBrowserRouter(createRoutesFromElements(
    <>
      <Route index element={<LoginPage landingPath={dashboardPath} />} />
      <Route path="/login" element={<LoginPage landingPath={dashboardPath} />} />
      <Route element={<RequireAdmin />}>
        <Route element={<AdminLayout />}>
          <Route path={dashboardPath} element={<DashboardPage />} />
          <Route path={learningPath} lazy={loadLearningRoute} />
          <Route path={demoLearningPath} element={<Navigate to={learningPath} replace />} />
          <Route path={sharedLearningPath} lazy={loadLearningRoute} />
          <Route path={learningProgressPath} lazy={async () => {
            const { LearningProgressList: Component } = await import('../features/learning-progress/LearningProgressPage')
            return { Component }
          }} />
          <Route path={learningStudentPath} lazy={async () => {
            const { LearningStudentDetail: Component } = await import('../features/learning-progress/LearningProgressPage')
            return { Component }
          }} />
          {adminPages.filter(({ path }) => ![dashboardPath, learningPath, learningProgressPath].includes(path)).map(({ path, title }) => (
            <Route key={path} path={path} element={<AdminPageHeading title={title} />} />
          ))}
          <Route path="*" element={<AdminNotFound />} />
        </Route>
      </Route>
    </>,
))
