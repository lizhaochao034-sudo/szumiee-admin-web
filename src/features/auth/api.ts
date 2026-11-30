export interface LoginValues { account: string; password: string }
export interface AdminIdentity { id: string; name: string; role: string }

/** 提交管理员凭据，保留密码的原始字符。 */
export function loginAdmin(values: LoginValues): Promise<Response> {
  return fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(values),
  })
}

/** 获取当前管理员身份。未登录时返回空值，服务异常交给调用方处理。 */
export async function fetchAdminIdentity(signal: AbortSignal): Promise<AdminIdentity | null> {
  const response = await fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store', signal })
  if (response.status === 401) return null
  if (!response.ok) throw new Error('无法验证登录状态')
  const identity: unknown = await response.json()
  if (typeof identity !== 'object' || identity === null || !('id' in identity) || !('name' in identity) || !('role' in identity) || typeof identity.id !== 'string' || typeof identity.name !== 'string' || typeof identity.role !== 'string') {
    throw new Error('管理员身份格式错误')
  }
  return { id: identity.id, name: identity.name, role: identity.role }
}

/** 请求服务端撤销当前会话。会话已失效时视为退出成功。 */
export async function logoutAdmin(): Promise<void> {
  const response = await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' })
  if (!response.ok && response.status !== 401) throw new Error('退出失败，请稍后重试。')
}
