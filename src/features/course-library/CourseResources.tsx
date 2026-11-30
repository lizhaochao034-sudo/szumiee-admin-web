import { DownloadOutlined, EnvironmentOutlined, LinkOutlined, SearchOutlined } from '@ant-design/icons'
import { Alert, Button, Checkbox, Empty, Form, Input, Modal, Popconfirm, Space, Spin } from 'antd'
import { useId, useState } from 'react'
import type { Chapter, LearningResource } from '../learning-data/types'
import { safeResourceUrl } from './courseEditorModel'
import styles from './CourseLibrary.module.css'

type ResourceState = { options: LearningResource[]; error?: string } | undefined
type Reference = NonNullable<Chapter['references']>[number]
type LibraryProps = { state: ResourceState; selected: string[]; disabled: boolean; onChange: (ids: string[]) => void }

/** 查询并勾选资料库文件，保留搜索结果之外的选择。 */
function ResourcePicker({ state, selected, disabled, onChange }: LibraryProps) {
  const [query, setQuery] = useState('')
  const term = query.trim().toLocaleLowerCase()
  const results = state?.options.filter((item) => [item.name, item.file_name, item.directory].some((field) => field.toLocaleLowerCase().includes(term)))
  if (!state) return <Spin size="small" />
  if (state.error) return <Alert type="error" showIcon title="资料库加载失败" description={state.error} />
  return <div className={styles.stack}>
    <Input type="search" prefix={<SearchOutlined />} aria-label="搜索现有资料" placeholder="搜索资料名称" value={query} onChange={(event) => setQuery(event.target.value)} />
    {results?.length ? <div className={styles.pickerList}>
      {results.map((item) => <Checkbox key={item.resource_id} disabled={disabled} checked={selected.includes(item.resource_id)}
        onChange={(event) => onChange(event.target.checked ? [...selected, item.resource_id] : selected.filter((id) => id !== item.resource_id))}>
        <strong>{item.name}</strong><small className={styles.cellNote}>{item.file_name} · {item.directory}</small>
      </Checkbox>)}
    </div> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有匹配的资料" />}
  </div>
}

/** 在模拟资料库中展示已关联文件，并提供示例下载和目录定位。 */
function LinkedFiles({ state, selected }: Pick<LibraryProps, 'state' | 'selected'>) {
  const [located, setLocated] = useState<LearningResource>()
  if (!selected.length) return null
  if (!state) return <Spin size="small" />
  return <>
    <ul className={styles.resourceList}>
      {selected.map((id) => {
        const item = state.options.find((resource) => resource.resource_id === id)
        return <li key={id}>
          {item ? <>
            <div><strong>{item.file_name}</strong><small className={styles.cellNote}>{item.directory}</small></div>
            <Space size={4} wrap>
              <Button size="small" icon={<DownloadOutlined />} href={'data:text/plain;charset=utf-8,' + encodeURIComponent(item.sample_text)} download={item.file_name}>下载</Button>
              <Button size="small" icon={<EnvironmentOutlined />} onClick={() => setLocated(item)}>资料库定位</Button>
            </Space>
          </> : <span className={styles.note}>资料暂不可用 · {id}</span>}
        </li>
      })}
    </ul>
    <Modal title="资料库定位" open={Boolean(located)} onCancel={() => setLocated(undefined)} footer={<Button onClick={() => setLocated(undefined)}>关闭</Button>}>
      <dl className={styles.location}>
        <dt>所在目录</dt><dd>{located?.directory}</dd>
        <dt>文件名</dt><dd>{located?.file_name}</dd>
      </dl>
    </Modal>
  </>
}

/** 展示课程已有文件，并提供课程级资料库关联。 */
export function CourseResourceLibrary(props: LibraryProps) {
  return <>
    {props.selected.length > 0 && <section className={styles.resourcePanel} aria-label="课程已有资料">
      <h3>课程已有资料</h3>
      <LinkedFiles state={props.state} selected={props.selected} />
    </section>}
    <details className={styles.courseInfo}>
      <summary>课程关联资料库 <span className={styles.note}>· {props.selected.length} 份</span></summary>
      <div className={styles.courseFields}><ResourcePicker {...props} /></div>
    </details>
  </>
}

/** 维护当前章节的参考链接及资料库引用，弹窗确认后才应用选择。 */
export function ChapterResources({ chapter, state, disabled, onChange }: {
  chapter: Chapter; state: ResourceState; disabled: boolean; onChange: (patch: Partial<Chapter>) => void
}) {
  const id = useId()
  const [link, setLink] = useState<(Reference & { index?: number })>()
  const [selection, setSelection] = useState<string[]>()
  const [error, setError] = useState('')
  const links = chapter.references ?? []
  const selected = chapter.resource_ids ?? []

  function editLink(value: Reference & { index?: number }) {
    setLink(value)
    setError('')
  }

  function saveLink() {
    if (!link || disabled) return
    const name = link.name.trim()
    const url = safeResourceUrl(link.url)
    if (!name || !url) {
      setError(!name ? '请输入资料名称。' : '请输入完整的 HTTP 或 HTTPS 链接。')
      return
    }
    const item = { name, url }
    onChange({ references: link.index === undefined ? [...links, item] : links.map((value, index) => index === link.index ? item : value) })
    setLink(undefined)
  }

  return <section className={styles.resourcePanel} aria-label="本章参考资料">
    <div className={styles.bar}>
      <h3>本章参考资料 <small className={styles.note}>共 {links.length + selected.length} 份</small></h3>
      <Space wrap>
        <Button size="small" icon={<LinkOutlined />} disabled={disabled} onClick={() => editLink({ name: '', url: '' })}>添加参考链接</Button>
        <Button size="small" disabled={disabled} onClick={() => setSelection(selected)}>从资料库选取</Button>
      </Space>
    </div>
    {links.length > 0 && <ul className={styles.resourceList}>
      {links.map((value, index) => <li key={index}>
        <div><strong>{value.name}</strong><small className={styles.cellNote}>{value.url}</small></div>
        <Space size={4} wrap>
          {safeResourceUrl(value.url) && <Button size="small" href={safeResourceUrl(value.url)} target="_blank" rel="noopener noreferrer">打开链接</Button>}
          <Button size="small" disabled={disabled} onClick={() => editLink({ ...value, index })}>修改</Button>
          <Popconfirm title="移除这个参考链接？" okText="移除" cancelText="取消" disabled={disabled}
            onConfirm={() => onChange({ references: links.filter((_, row) => row !== index) })}>
            <Button size="small" danger disabled={disabled}>移除</Button>
          </Popconfirm>
        </Space>
      </li>)}
    </ul>}
    <LinkedFiles state={state} selected={selected} />
    {!links.length && !selected.length && <p className={styles.note}>本章暂无参考资料。</p>}
    <Modal title={link?.index === undefined ? '添加参考链接' : '修改参考链接'} open={Boolean(link)} okText="保存链接" cancelText="取消"
      onOk={saveLink} onCancel={() => setLink(undefined)} okButtonProps={{ disabled }} destroyOnHidden>
      {link && <Form layout="vertical" component="div" disabled={disabled}>
        {error && <Alert type="error" showIcon title={error} />}
        <Form.Item label="资料名称" htmlFor={id + '-name'} required>
          <Input id={id + '-name'} value={link.name} maxLength={180} onChange={(event) => setLink({ ...link, name: event.target.value })} />
        </Form.Item>
        <Form.Item label="参考链接" htmlFor={id + '-url'} required>
          <Input id={id + '-url'} type="url" value={link.url} onChange={(event) => setLink({ ...link, url: event.target.value })} />
        </Form.Item>
      </Form>}
    </Modal>
    <Modal title="从资料库选取" open={Boolean(selection)} okText="确认关联" cancelText="取消" okButtonProps={{ disabled: disabled || !state || Boolean(state.error) }}
      onOk={() => { if (selection && !disabled) onChange({ resource_ids: selection }); setSelection(undefined) }} onCancel={() => setSelection(undefined)} destroyOnHidden>
      {selection && <ResourcePicker state={state} selected={selection} onChange={setSelection} disabled={disabled} />}
    </Modal>
  </section>
}
