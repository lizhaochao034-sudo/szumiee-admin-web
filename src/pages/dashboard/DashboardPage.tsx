import { AdminPageHeading } from '../AdminPageHeading'
import { dashboardPath, findAdminPage } from '../../app/navigation'

/** 渲染登录后的协会概览首页。 */
export default function DashboardPage() {
  return <AdminPageHeading title={findAdminPage(dashboardPath)!.page.title} />
}
