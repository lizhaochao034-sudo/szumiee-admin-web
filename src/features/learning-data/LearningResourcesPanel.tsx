import { PlusOutlined } from '@ant-design/icons'
import { Alert, Button, Checkbox, Input, Modal, Space } from 'antd'
import { useId, useState } from 'react'
import { useAdminSession } from '../auth/session'
import { emptyResources, normalizeResourceUrl, useLocalLearningResources, type ResourceLink } from './localLearningResources'
import type { Chapter, CourseContent } from './types'
import styles from './LearningResourcesPanel.module.css'

type Props = { courseId: string; content: CourseContent; chapter?: Chapter; collapsible?: boolean }
type Dialog = { kind: 'link'; name: string; url: string } | { kind: 'note'; note: string } | { kind: 'choose'; urls: string[] }
const titles = { link: '添加链接', note: '编辑说明', choose: '选择课程链接' }

function collectLinks(links: Array<{ name: string; url: string | null }>) {
  const result = new Map<string, ResourceLink>()
  for (const { name, url } of links) {
    const href = normalizeResourceUrl(url ?? undefined)
    if (href && !result.has(href)) result.set(href, { name, url: href })
  }
  return result
}

/** 在学习路线和课程库共用课程资料及章节链接，切换章节时丢弃未提交的弹窗输入。 */
export default function LearningResourcesPanel(props: Props) {
  const { identity } = useAdminSession()
  const scope = JSON.stringify([identity.id, props.courseId, props.chapter?.chapter_id])
  return <ResourceSection key={scope} adminId={identity.id} {...props} />
}

/** 展示共享资料和本地资料，保存当前课程或章节的修改。 */
function ResourceSection({ adminId, courseId, content, chapter, collapsible }: Props & { adminId: string }) {
  const displayId = useId()
  const course = useLocalLearningResources(adminId, courseId)
  const chapterResources = useLocalLearningResources(adminId, courseId, chapter?.chapter_id)
  const storage = chapter ? chapterResources : course
  const resources = storage.data ?? emptyResources
  const [dialog, setDialog] = useState<Dialog>()
  const [error, setError] = useState('')
  const courseLinks = collectLinks([...(content.materials ?? []), ...(course.data?.links ?? [])])
  const inheritedLinks = resources.selectedUrls.flatMap((url) => courseLinks.get(url) ?? [])
  const links = chapter ? collectLinks([...(chapter.references ?? []), ...resources.links, ...inheritedLinks]) : courseLinks
  const unlinkedMaterials = chapter ? [] : (content.materials ?? []).filter((material) => !normalizeResourceUrl(material.url ?? undefined))
  const note = resources.note || (chapter ? '' : content.material_notes)

  function open(next: Dialog) {
    setError('')
    setDialog(next)
  }

  function save() {
    if (!dialog) return
    try {
      if (dialog.kind === 'link') {
        const name = dialog.name.trim()
        const url = normalizeResourceUrl(dialog.url)
        if (!name) throw new Error('请输入链接名称。')
        if (!url) throw new Error('请输入完整的 HTTP 或 HTTPS 链接，地址不能含用户名和密码。')
        storage.update((current) => {
          if (links.has(url) || current.links.some((item) => item.url === url)) throw new Error('此链接已添加。')
          return { ...current, links: [...current.links, { name, url }] }
        })
      } else if (dialog.kind === 'note') {
        storage.update((current) => ({ ...current, note: dialog.note.trim() }))
      } else {
        storage.update((current) => ({ ...current, selectedUrls: dialog.urls.filter((url) => courseLinks.has(url)) }))
      }
      setDialog(undefined)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '无法保存学习资料。')
    }
  }

  const panel = <section className={styles.panel} aria-labelledby={displayId}>
    <div className={styles.heading}>
      <h3 id={displayId}>{chapter ? '本章参考资料' : '学习资料说明'}{chapter && <small className={styles.count}>共 {links.size} 项</small>}</h3>
      <Space size={6} wrap>
        <Button size="small" color={chapter ? 'primary' : undefined} variant={chapter ? 'filled' : undefined} icon={chapter ? <PlusOutlined /> : undefined}
          disabled={!storage.data} onClick={() => open({ kind: 'link', name: '', url: '' })}>{chapter ? '添加参考链接' : '添加链接'}</Button>
        {chapter && <Button size="small" disabled={!storage.data || !course.data} onClick={() => open({ kind: 'choose', urls: resources.selectedUrls })}>选择课程链接</Button>}
        <Button size="small" disabled={!storage.data} onClick={() => open({ kind: 'note', note: resources.note })}>编辑说明</Button>
      </Space>
    </div>
    <small className={styles.muted}>新增链接和说明仅保存在当前浏览器。</small>
    {!storage.data && <Alert showIcon type="warning" title="暂时无法读取或保存本地学习资料。" />}
    {note && <p className={styles.note}>{note}</p>}
    {links.size || unlinkedMaterials.length ? <ul className={styles.links}>
      {[...links.values()].map(({ name, url }) => <li key={url}><a href={url} target="_blank" rel="noopener noreferrer">{name}</a></li>)}
      {unlinkedMaterials.map(({ name }, index) => <li key={index}>{name} <small className={styles.muted}>暂无可打开的链接</small></li>)}
    </ul> : <p className={styles.muted}>{chapter ? '暂无参考链接' : '暂无资料链接'}</p>}
    {dialog && <Modal open title={titles[dialog.kind]} okText="保存" cancelText="取消" onCancel={() => setDialog(undefined)} onOk={save}>
      <div className={styles.fields}>
        {error && <Alert showIcon type="error" title={error} />}
        {dialog.kind === 'link' && <>
          <label>链接名称<Input aria-label="链接名称" maxLength={120} value={dialog.name} onChange={(event) => setDialog({ ...dialog, name: event.target.value })} /></label>
          <label>链接地址<Input aria-label="链接地址" placeholder="https://" maxLength={2048} value={dialog.url} onChange={(event) => setDialog({ ...dialog, url: event.target.value })} /></label>
        </>}
        {dialog.kind === 'note' && <label>资料说明<Input.TextArea aria-label="资料说明" rows={4} maxLength={2000} value={dialog.note} onChange={(event) => setDialog({ ...dialog, note: event.target.value })} /></label>}
        {dialog.kind === 'choose' && (courseLinks.size ? <div className={styles.fields}>
          {[...courseLinks.values()].map(({ name, url }) => <Checkbox key={url} checked={dialog.urls.includes(url)} onChange={(event) => {
            const urls = event.target.checked ? [...dialog.urls, url] : dialog.urls.filter((item) => item !== url)
            setDialog({ kind: 'choose', urls })
          }}>{name}</Checkbox>)}
        </div> : <p className={styles.muted}>请先返回课程章节，添加课程资料链接。</p>)}
      </div>
    </Modal>}
  </section>

  return collapsible ? <details className={styles.collapsible}>
    <summary><strong>课程资源与资料</strong><small className={styles.muted}>{links.size + unlinkedMaterials.length} 项资料</small></summary>
    {panel}
  </details> : panel
}
