import {
  Alert,
  Avatar,
  Breadcrumb,
  Button,
  Drawer,
  Dropdown,
  Layout,
  Menu,
} from 'antd'
import type { MenuProps } from 'antd'
import {
  BookOutlined,
  ContactsOutlined,
  DashboardOutlined,
  FolderOpenOutlined,
  LogoutOutlined,
  MailOutlined,
  MenuOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  SafetyCertificateOutlined,
  SettingOutlined,
  TeamOutlined,
  UserOutlined,
} from '@ant-design/icons'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router'
import { adminNavigation, dashboardPath, findAdminPage, sidebarSettings, type AdminNavItem, type AdminPage } from '../../app/navigation'
import { useAdminSession } from '../../features/auth/session'
import logo from '../../shared/assets/association-logo.jpg'
import styles from './AdminLayout.module.css'

const { Header, Sider, Content } = Layout
type IconName = 'dashboard' | 'learning' | 'people' | 'mail' | 'certificate' | 'folder' | 'agent' | 'settings'
const iconMap: Record<IconName, ReactNode> = {
  dashboard: <DashboardOutlined />, learning: <BookOutlined />, people: <TeamOutlined />, mail: <MailOutlined />,
  certificate: <SafetyCertificateOutlined />, folder: <FolderOpenOutlined />, agent: <ContactsOutlined />, settings: <SettingOutlined />,
}

/** 将导航配置转换为 Ant Design 菜单项，供桌面侧栏和移动 Drawer 共用。 */
function pageMenuItem(page: AdminPage) {
  return { key: page.path, icon: page.icon ? iconMap[page.icon as IconName] : undefined, label: page.title }
}

type MenuItem = NonNullable<NonNullable<MenuProps['items']>[number]>

function buildMenuItem(item: AdminNavItem): MenuItem {
  if (item.kind === 'page') return pageMenuItem(item)
  const children = item.children.map(buildMenuItem)
  if (item.kind === 'section') return { key: item.key, type: 'group', label: item.title, children }
  return { key: item.key, icon: iconMap[item.icon], label: item.title, children }
}

const menuItems = adminNavigation.map(buildMenuItem)
const settingsMenuItems = [pageMenuItem(sidebarSettings)]

/**
 * 渲染管理员后台的统一页面框架。
 *
 * 桌面端固定 224px 侧栏和 76px 顶栏，窄屏下通过 Drawer 展开同一份导航，内容区域使用 Outlet 承载当前路由页面。
 */
export default function AdminLayout() {
  const location = useLocation()
  const navigate = useNavigate()
  const [logoutError, setLogoutError] = useState('')
  const { identity, logout } = useAdminSession()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const current = findAdminPage(location.pathname)
  const [menuState, setMenuState] = useState(() => ({
    pathname: location.pathname,
    keys: current?.submenuKey ? [current.submenuKey] : [],
  }))
  const selectedKeys = current ? [current.page.path] : []
  const { keys: openKeys } = menuState

  // 路由切换只补开目标分组，保留用户已经展开的其他分组。
  if (menuState.pathname !== location.pathname) {
    const targetGroup = current?.submenuKey
    const keys = targetGroup && !openKeys.includes(targetGroup) ? [...openKeys, targetGroup] : openKeys
    setMenuState({ pathname: location.pathname, keys })
  }
  const breadcrumbItems = current
    ? [{ title: <Link to={dashboardPath}>管理后台</Link> }, ...current.parents.map((title) => ({ title })), { title: current.page.title }]
    : [{ title: <Link to={dashboardPath}>管理后台</Link> }, { title: '页面不存在' }]

  function handleMenuClick({ key }: { key: string }) {
    const destination = findAdminPage(key)?.page.path
    if (!destination) return
    navigate(destination)
    setDrawerOpen(false)
  }

  async function handleLogout() {
    setLogoutError('')
    try { await logout() } catch { setLogoutError('退出登录失败，请稍后重试。') }
  }

  const accountMenu: MenuProps['items'] = [
    { key: 'identity', disabled: true, label: identity.role, icon: <UserOutlined /> },
    { type: 'divider' },
    { key: 'logout', label: '退出登录', icon: <LogoutOutlined />, onClick: handleLogout },
  ]
  function renderNavigation(compact = false) {
    return (
      <Menu
        className={styles.navigation}
        mode="inline"
        inlineCollapsed={compact}
        items={menuItems}
        selectedKeys={selectedKeys}
        openKeys={compact ? undefined : openKeys}
        onOpenChange={(keys) => { if (!compact) setMenuState({ pathname: location.pathname, keys }) }}
        onClick={handleMenuClick}
        aria-label="主导航"
      />
    )
  }

  function renderSettings(compact = false) {
    return <Menu className={styles.settings} mode="inline" inlineCollapsed={compact} items={settingsMenuItems} selectedKeys={selectedKeys} onClick={handleMenuClick} aria-label="个人导航" />
  }

  const brand = (
    <div className={styles.brand}>
      <img src={logo} alt="卓越医学工程师协会会标" />
      <div><strong>卓工协会</strong><small>ADMIN CONSOLE</small></div>
    </div>
  )
  const profile = (
    <Dropdown menu={{ items: accountMenu }} trigger={['click']}>
      <Button className={styles.profile} aria-label="管理员账号菜单">
        <Avatar size={36} icon={<UserOutlined />} />
        <span className={styles.profileText}><strong>{identity.name}</strong><small>协会管理员</small></span>
      </Button>
    </Dropdown>
  )

  return (
    <Layout className={styles.layout}>
      <Sider id="admin-sidebar" className={styles.sidebar} width={224} collapsedWidth={76} collapsed={collapsed} theme="light" trigger={null}>
        <div className={collapsed ? styles.compact : undefined}>
          <div className={styles.sidebarHeading}>
            {brand}
            <Button className={styles.desktopToggle} type="text" aria-label={collapsed ? '展开侧栏' : '收起侧栏'} aria-expanded={!collapsed} aria-controls="admin-sidebar" icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />} onClick={() => setCollapsed(!collapsed)} />
          </div>
          {profile}
          <div className={styles.scroll}>{renderNavigation(collapsed)}</div>
          <div className={styles.footer}>{renderSettings(collapsed)}</div>
        </div>
      </Sider>
      <Layout className={styles.main}>
        <Header className={styles.header}>
          {logoutError && <Alert className={styles.alert} type="error" showIcon title={logoutError} />}
          <Button className={styles.mobileToggle} type="text" aria-label="打开导航菜单" icon={<MenuOutlined />} onClick={() => setDrawerOpen(true)} />
          <Breadcrumb items={breadcrumbItems} />
        </Header>
        <Content className={styles.content}><main><Outlet /></main></Content>
      </Layout>
      <Drawer className={styles.drawer} title="卓工协会" placement="left" size={280} open={drawerOpen} onClose={() => setDrawerOpen(false)}>
        {profile}
        {renderNavigation()}
        {renderSettings()}
      </Drawer>
    </Layout>
  )
}
