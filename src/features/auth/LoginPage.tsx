/**
 * @fileoverview 渲染管理员登录页，提交凭据并反馈认证结果。
 *
 * 表单调用 features/auth/api.ts 的 loginAdmin，按 401、503 和其他失败分别提示；
 * 成功后用 replace 跳转到路由层传入的 landingPath，返回键不会回到登录表单。
 * 页面不判断已有会话，命中根路径或 /login 时总是渲染表单。
 */

import { Alert, Button, Form, Input } from 'antd'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { loginAdmin, type LoginValues } from './api'
import logo from '../../shared/assets/association-logo.jpg'
import './login.css'

/**
 * 渲染品牌介绍区和登录表单，认证成功后跳转到落地页。
 *
 * 落地地址由路由层注入（当前为 navigation.ts 的 dashboardPath），组件内不硬编码目标，
 * 便于登录后改投其他页面。账号只校验非空并拒绝纯空白，首尾空白由后端 login 去除；
 * 密码按输入原样提交，空格可能是密码的一部分，前端不做裁剪和强度校验。
 *
 * @param props 路由层传入的配置，landingPath 为登录成功后的跳转地址。
 */
export default function LoginPage({ landingPath }: { landingPath: string }) {
  const navigate = useNavigate()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  /**
   * 提交登录表单，按响应状态展示错误或跳转到落地页。
   *
   * 401 视为账号或密码错误，503 视为认证服务暂不可用，其余非 2xx 走通用失败提示；
   * 网络异常在 catch 中提示重试。成功时用 replace 跳转，登录页不留在浏览器历史中。
   * 每次提交先清空旧错误，finally 中解除按钮 loading，失败后可以直接重试。
   *
   * @param values 表单校验通过的账号与原始密码。
   */
  async function handleSubmit(values: LoginValues) {
    setPending(true)
    setError('')
    try {
      const response = await loginAdmin(values)
      // 401 与 503 由后端 app/auth/router.py 区分返回，其余状态统一按失败处理。
      if (response.status === 401) { setError('账号或密码错误'); return }
      if (response.status === 503) { setError('登录服务暂不可用，请稍后重试。'); return }
      if (!response.ok) { setError('登录失败，请稍后重试。'); return }
      navigate(landingPath, { replace: true })
    } catch { setError('登录请求失败，请检查网络后重试。') }
    finally { setPending(false) }
  }

  return (
    <main className="admin-login">
      <aside className="login-brand" aria-label="卓工协会"><div className="login-brand__identity"><img src={logo} alt="" width={44} height={44} /><div><strong>卓工协会</strong><span lang="en">EXCELLENT MEDICAL ENGINEERS</span></div></div><div className="login-brand__story"><p className="login-brand__eyebrow" lang="en">ADMIN CONSOLE</p><p className="login-brand__headline">让管理更有序，<br />让成长被看见。</p><p className="login-brand__description">连接课程、成员与每一段学习进程。</p><div className="login-art" aria-hidden="true"><div className="login-art__orbit" /><div className="login-art__tile"><span className="login-art__cap"><span className="login-art__tassel" /></span></div></div></div><p className="login-brand__caption">卓越医学工程师协会 · 综合管理后台</p></aside>
      <section className="login-panel" aria-labelledby="login-title"><div className="login-panel__content"><header className="login-panel__header"><span className="login-panel__welcome">欢迎回来</span><h1 id="login-title">登录综合管理后台</h1><p>请使用独立的管理员账号登录。</p></header><Form<LoginValues> name="admin-login" layout="vertical" size="large" requiredMark={false} onFinish={handleSubmit} onValuesChange={() => setError('')}><Form.Item label="管理员账号" name="account" rules={[{ required: true, whitespace: true, message: '请输入管理员账号' }]}><Input placeholder="请输入管理员账号" autoComplete="username" maxLength={128} /></Form.Item><Form.Item label="密码" name="password" rules={[{ required: true, message: '请输入密码' }]}><Input.Password placeholder="请输入密码" autoComplete="current-password" /></Form.Item><Button type="primary" htmlType="submit" autoInsertSpace={false} block loading={pending}>登录</Button>{error && <Alert className="login-panel__status" title={error} type="error" showIcon />}</Form></div></section>
    </main>
  )
}
