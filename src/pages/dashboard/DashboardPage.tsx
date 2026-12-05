/**
 * @fileoverview 渲染协会概览的占位页，仅显示导航中登记的栏目标题。
 *
 * 概览的数据面板尚未接入，标题通过 findAdminPage(dashboardPath) 从统一导航读取；
 * 后续补齐业务内容时应替换本组件，而不是在路由表里另开一个占位分支。
 */

import { AdminPageHeading } from '../AdminPageHeading'
import { dashboardPath, findAdminPage } from '../../app/navigation'

/**
 * 从统一导航读取协会概览标题并渲染占位页。
 *
 * dashboardPath 在导航表中始终存在，因此查找结果可直接断言；若该页面被移除，
 * 断言会在此处抛出，比渲染出空标题更早暴露配置错误。
 */
export default function DashboardPage() {
  return <AdminPageHeading title={findAdminPage(dashboardPath)!.page.title} />
}
