import { createContext, useContext } from 'react'
import type { AdminIdentity } from './api'

export const AdminSessionContext = createContext<{ identity: AdminIdentity; logout: () => Promise<void> } | null>(null)

/** 在后台路由中读取已经验证的管理员会话。 */
export function useAdminSession() {
  const session = useContext(AdminSessionContext)
  if (!session) throw new Error('管理员会话只能在受保护的路由中使用。')
  return session
}
