import { Result } from 'antd'
import { useEffect } from 'react'
import { Link } from 'react-router'
import { dashboardPath } from '../app/navigation'
import styles from './AdminPageHeading.module.css'

/** 显示当前栏目标题，保留空间供业务功能逐步接入。 */
export function AdminPageHeading({ title }: { title: string }) {
  useEffect(() => {
    document.title = title + ' · 卓工协会管理后台'
    return () => { document.title = '卓工协会 · 综合管理后台' }
  }, [title])

  return <h1 className={styles.heading}>{title}</h1>
}

/** 显示后台未知地址的提示，并提供返回默认页的入口。 */
export function AdminNotFound() {
  return <Result status="404" title="页面不存在" extra={<Link to={dashboardPath}>返回协会概览</Link>} />
}
