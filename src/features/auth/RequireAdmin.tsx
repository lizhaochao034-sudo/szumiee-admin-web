import { Button, Result, Spin } from 'antd'
import { useEffect, useState } from 'react'
import { Navigate, Outlet } from 'react-router'
import { fetchAdminIdentity, logoutAdmin, type AdminIdentity } from './api'
import { AdminSessionContext } from './session'

type SessionState = { status: 'loading' | 'anonymous' | 'unavailable' } | { status: 'ready'; identity: AdminIdentity }

/** 恢复并共享管理员会话，统一处理未登录和服务暂不可用。 */
export default function RequireAdmin() {
  const [session, setSession] = useState<SessionState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    void fetchAdminIdentity(controller.signal).then((identity) => {
      if (!controller.signal.aborted) setSession(identity ? { status: 'ready', identity } : { status: 'anonymous' })
    }).catch(() => {
      if (!controller.signal.aborted) setSession({ status: 'unavailable' })
    })
    return () => controller.abort()
  }, [attempt])

  async function logout() {
    await logoutAdmin()
    setSession({ status: 'anonymous' })
  }

  switch (session.status) {
    case 'loading': return <main className="route-message" role="status"><Spin /> 正在验证登录状态…</main>
    case 'anonymous': return <Navigate to="/login" replace />
    case 'unavailable': return <main><Result status="warning" title="登录服务暂不可用" extra={
      <Button type="primary" onClick={() => { setSession({ status: 'loading' }); setAttempt(attempt + 1) }}>重试</Button>
    } /></main>
    case 'ready': return <AdminSessionContext value={{ identity: session.identity, logout }}><Outlet /></AdminSessionContext>
  }
}
