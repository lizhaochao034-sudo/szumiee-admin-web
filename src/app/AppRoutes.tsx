import { createBrowserRouter, createRoutesFromElements, Navigate, Route } from 'react-router'
import LoginPage from '../features/auth/LoginPage'
import RequireAdmin from '../features/auth/RequireAdmin'
import AdminLayout from '../layouts/admin/AdminLayout'
import DashboardPage from '../pages/dashboard/DashboardPage'
import { AdminPageHeading, AdminNotFound } from '../pages/AdminPageHeading'
import SharedLearningWorkspace, { sharedLearningPath } from '../pages/learning/SharedLearningWorkspace'
import { adminPages, dashboardPath, demoLearningPath, learningPath } from './navigation'

/** 区分公开登录页和共享后台框架的受保护路由。 */
export const router = createBrowserRouter(createRoutesFromElements(
    <>
      <Route index element={<LoginPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAdmin />}>
        <Route element={<AdminLayout />}>
          <Route path={dashboardPath} element={<DashboardPage />} />
          <Route path={learningPath} element={<SharedLearningWorkspace />} />
          <Route path={demoLearningPath} element={<Navigate to={learningPath} replace />} />
          <Route path={sharedLearningPath} element={<SharedLearningWorkspace />} />
          {adminPages.filter(({ path }) => path !== dashboardPath && path !== learningPath).map(({ path, title }) => (
            <Route key={path} path={path} element={<AdminPageHeading title={title} />} />
          ))}
          <Route path="*" element={<AdminNotFound />} />
        </Route>
      </Route>
    </>,
))
