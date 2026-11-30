export type AdminIcon = 'dashboard' | 'learning' | 'people' | 'mail' | 'certificate' | 'folder' | 'agent' | 'settings'
export type AdminPage = { kind: 'page'; path: string; title: string; icon?: AdminIcon }
export type AdminSubmenu = { kind: 'submenu'; key: string; title: string; icon: AdminIcon; children: readonly AdminPage[] }
export type AdminSection = { kind: 'section'; key: string; title: string; children: readonly (AdminPage | AdminSubmenu)[] }
export type AdminNavItem = AdminPage | AdminSection | AdminSubmenu

function page(path: string, title: string, icon?: AdminIcon): AdminPage {
  return { kind: 'page', path, title, icon }
}

export const dashboardPath = '/dashboard'
export const learningPath = '/learning/routes'
export const demoLearningPath = '/learning/demo'
export const sidebarSettings = page('/settings', '个人设置', 'settings')
export const adminNavigation: readonly AdminNavItem[] = [
  page(dashboardPath, '协会概览', 'dashboard'),
  { kind: 'section', key: 'workspace', title: 'WORKSPACE · 工作台', children: [
    { kind: 'submenu', key: 'learning', title: '学习管理', icon: 'learning', children: [
      page(learningPath, '学习路线'),
      page('/learning/progress', '学习情况'),
    ] },
    { kind: 'submenu', key: 'people', title: '人员管理', icon: 'people', children: [
      page('/people/members', '成员管理'),
      page('/people/tutors', '助教管理'),
      page('/people/departments', '部门管理'),
      page('/people/admins', '管理员管理'),
    ] },
    page('/notices', '消息通知', 'mail'),
  ] },
  { kind: 'section', key: 'management', title: 'MANAGEMENT · 管理', children: [
    page('/certifications', '工程师认证', 'certificate'),
    page('/documents', '资料管理', 'folder'),
    page('/agents', 'Agent 管理', 'agent'),
  ] },
]

type PageMatch = { page: AdminPage; parents: string[]; submenuKey?: string }

function collectPages(item: AdminNavItem): PageMatch[] {
  switch (item.kind) {
    case 'page': return [{ page: item, parents: [] }]
    case 'section': return item.children.flatMap(collectPages)
    case 'submenu': return item.children.map((child) => ({ page: child, parents: [item.title], submenuKey: item.key }))
  }
}

const pageMatches = [...adminNavigation, sidebarSettings].flatMap(collectPages)
export const adminPages = pageMatches.map((entry) => entry.page)

/** 根据当前地址查找菜单页和面包屑所需的父级名称。 */
export function findAdminPage(pathname: string): PageMatch | undefined {
  const path = pathname.replace(/\/+$/, '')
  return pageMatches.find((entry) => entry.page.path === path)
}
