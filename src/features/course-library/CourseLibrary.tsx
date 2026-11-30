import { ArrowLeftOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons'
import { Alert, Button, Collapse, Empty, Input, Modal, Popconfirm, Select, Space, Table, Tag, Typography } from 'antd'
import type { TableColumnsType } from 'antd'
import type { ReactNode } from 'react'
import { useId, useRef, useState } from 'react'
import type { CourseContent, CourseRecord, LearningRepository, LearningSnapshot } from '../learning-data/types'
import CourseEditor from './CourseEditor'
import { copyContent, coursePayload, currentContent, editorContent, latestVersion, referencingRoutes, safeResourceUrl, validateCourseEditor } from './courseEditorModel'
import styles from './CourseLibrary.module.css'

type Props = {
  snapshot: LearningSnapshot
  repo: LearningRepository
  refresh: () => Promise<void>
  onDirty: (dirty: boolean) => void
  readOnly?: boolean
  onCreateShared?: () => void
  selectedCourseId?: string
  onSelectCourse?: (id: string | undefined) => void
  headerActions?: ReactNode
  entry?: { token: string; courseId?: string; chapterId?: string; routeId?: string; version?: number }
  onReturnToRoute?: (course?: { courseId: string; version: number }) => void
}
type Editor = { id: string; initial: CourseContent; content: CourseContent; source: string; isNew: boolean }
type Action = 'draft' | 'version' | 'delete' | 'copy' | 'status' | 'refresh'

function getError(error: unknown) {
  return error instanceof Error ? error.message : '请稍后重试。'
}

function createEditor(course?: CourseRecord, entry?: Props['entry']): Editor {
  const version = course && (course.versions.find((item) => item.version === entry?.version) ?? latestVersion(course))
  const initial = editorContent(course?.draft ?? version?.content)
  return {
    id: course?.course_id ?? crypto.randomUUID(), initial, content: initial, isNew: !course,
    source: course?.draft ? '独立草稿' : version ? '基于可用版本 v' + version.version : '新课程',
  }
}

/** 展示课程库，并按路线入口标识开启独立的演示编辑会话。 */
export default function CourseLibrary(props: Props) {
  return <CourseLibrarySession key={props.readOnly ? 'shared' : props.entry?.token} {...props} />
}

/** 复用课程目录，按数据模式切换只读详情和演示编辑。 */
function CourseLibrarySession({ snapshot, repo, refresh, onDirty, headerActions, entry: routeEntry, onReturnToRoute,
  readOnly = false, onCreateShared, selectedCourseId, onSelectCourse }: Props) {
  const entry = readOnly ? undefined : routeEntry
  const [localSelection, setLocalSelection] = useState(selectedCourseId)
  const sharedId = readOnly ? (onSelectCourse ? selectedCourseId : localSelection) : undefined
  const sharedCourse = sharedId ? snapshot.courses.find((course) => course.course_id === sharedId) : undefined
  const contentFor = (course: CourseRecord) => readOnly ? course.databaseContent : currentContent(course)
  const sharedStatuses = readOnly ? [...new Set(snapshot.courses.map(sharedCourseStatus))] : []
  const entryCourse = entry?.courseId ? snapshot.courses.find((course) => course.course_id === entry.courseId) : undefined
  const invalidEntry = Boolean(entry?.courseId && !entryCourse)
  const returnToRoute = entry && onReturnToRoute
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<string>()
  const [editor, setEditor] = useState<Editor | undefined>(() => entry && !invalidEntry ? createEditor(entryCourse, entry) : undefined)
  const [validationMode, setValidationMode] = useState<'draft' | 'version'>()
  const [activeAction, setActiveAction] = useState<Action>()
  const [needsRefresh, setNeedsRefresh] = useState(false)
  const [operationError, setOperationError] = useState('')
  const [success, setSuccess] = useState('')
  const [historyId, setHistoryId] = useState<string>()
  const [refsId, setRefsId] = useState<string>()
  const tableRegion = useRef<HTMLDivElement>(null)
  const lock = useRef(false)
  const afterRefresh = useRef<(() => Promise<void> | void) | undefined>(undefined)
  const validationAlert = useRef<HTMLDivElement>(null)
  const dirty = !!editor && JSON.stringify(editor.content) !== JSON.stringify(editor.initial)
  const term = query.trim().toLocaleLowerCase()
  const filtered = snapshot.courses.filter((course) => {
    const content = contentFor(course)
    if (term && !content?.name.toLocaleLowerCase().includes(term)) return false
    if (readOnly) return !status || status === sharedCourseStatus(course)
    if (status === 'draft' && (course.status === 'disabled' || !course.draft)) return false
    if (status === 'available' && (course.status === 'disabled' || course.versions.length === 0)) return false
    if (status === 'disabled' && course.status !== 'disabled') return false
    return true
  })
  const history = snapshot.courses.find((course) => course.course_id === historyId)
  const refs = refsId ? referencingRoutes(snapshot.routes, refsId) : []
  const hasEditorRefs = editor && referencingRoutes(snapshot.routes, editor.id).length > 0
  const resetTableScroll = () => tableRegion.current?.scrollTo({ top: 0 })
  const blocked = Boolean(activeAction) || needsRefresh

  function clearNotice() {
    setOperationError('')
    setSuccess('')
  }

  function selectSharedCourse(id: string | undefined) {
    if (onSelectCourse) onSelectCourse(id)
    else setLocalSelection(id)
  }

  function showEditor(course?: CourseRecord) {
    if (readOnly) return
    if (blocked || (dirty && !window.confirm('当前课程有未保存的修改。确定放弃这些修改？'))) return
    setEditor(createEditor(course))
    setValidationMode(undefined)
    onDirty(false)
    clearNotice()
  }

  function closeEditor() {
    if (blocked || (dirty && !window.confirm('当前课程有未保存的修改。确定返回课程库？'))) return
    setEditor(undefined)
    onDirty(false)
    clearNotice()
    returnToRoute?.()
  }

  async function refreshAndFinish() {
    await refresh()
    await afterRefresh.current?.()
    afterRefresh.current = undefined
  }

  async function mutate(action: Exclude<Action, 'refresh'>, task: () => Promise<void>, message: string, afterWrite?: () => void, afterReload?: () => Promise<void> | void) {
    if (readOnly || lock.current || needsRefresh) return
    lock.current = true
    setActiveAction(action)
    clearNotice()
    try {
      await task()
      afterWrite?.()
      afterRefresh.current = afterReload
      setSuccess(message)
      // 写入成功而刷新失败时禁止重复写入，以免意外增加版本。
      try {
        await refreshAndFinish()
      } catch (error) {
        setNeedsRefresh(true)
        setOperationError('操作已完成，但课程列表刷新失败。' + getError(error))
      }
    } catch (error) {
      setOperationError('操作失败。' + getError(error))
    } finally {
      lock.current = false
      setActiveAction(undefined)
    }
  }

  async function retryRefresh() {
    if (lock.current) return
    lock.current = true
    setActiveAction('refresh')
    try {
      await refreshAndFinish()
      setNeedsRefresh(false)
      setOperationError('')
    } catch (error) {
      setOperationError('课程列表刷新失败。' + getError(error))
    } finally {
      lock.current = false
      setActiveAction(undefined)
    }
  }

  function save(mode: 'draft' | 'version') {
    if (!editor || blocked) return
    if (validateCourseEditor(editor.content, mode).size) {
      setValidationMode(mode)
      validationAlert.current?.focus()
      validationAlert.current?.scrollIntoView({ block: 'nearest' })
      return
    }
    return mutate(mode, () => repo.saveCourse(editor.id, coursePayload(editor.content), mode),
      mode === 'draft' ? '课程草稿已保存。' : '可用版本已保存。现有路线仍引用原版本。', () => {
        setEditor(undefined)
        onDirty(false)
      }, returnToRoute ? async () => {
        if (mode === 'draft' || !editor.isNew) returnToRoute()
        else {
          // 从持久化结果读取版本号，以免沿用编辑会话开始时的旧版本号。
          const record = (await repo.load()).courses.find((course) => course.course_id === editor.id)
          const version = record && latestVersion(record)
          if (!version) throw new Error('找不到已保存的课程版本。')
          returnToRoute({ courseId: editor.id, version: version.version })
        }
      } : undefined)
  }

  function copyCourse(course: CourseRecord) {
    const source = currentContent(course)
    if (!source || blocked) return
    const id = crypto.randomUUID()
    const initial = copyContent(source)
    return mutate('copy', () => repo.saveCourse(id, initial, 'draft'), '已复制为新课程草稿。', () => {
      setEditor({ id, initial, content: initial, source: '独立草稿', isNew: false })
      setValidationMode(undefined)
      onDirty(false)
    })
  }

  function deleteCourse(course: CourseRecord) {
    // 确认弹层打开期间数据可能刷新，提交前重新检查当前记录。
    const current = snapshot.courses.find(({ course_id }) => course_id === course.course_id)
    if (!current || current.versions.length || referencingRoutes(snapshot.routes, current.course_id).length) {
      setOperationError('当前课程已生成可用版本、已有路线依赖或已被删除。')
      return
    }
    return mutate('delete', () => repo.deleteCourse(course.course_id), '课程草稿已删除。')
  }

  const columns: TableColumnsType<CourseRecord> = [
    { title: '课程名称', render: (_, course) => (
      <button type="button" className={styles.nameButton} disabled={blocked} onClick={() => readOnly ? selectSharedCourse(course.course_id) : showEditor(course)}>
        {contentFor(course)?.name || '未命名课程'}
      </button>
    ) },
    { title: '节数', width: '10%', align: 'center', render: (_, course) => contentFor(course)?.chapters.length ?? 0 },
    { title: '内容版本', width: '13%', align: 'center', render: (_, course) => {
      if (readOnly) return '未提供'
      const version = latestVersion(course)
      return <>{version ? 'v' + version.version : '尚无可用版本'}{course.draft && <small className={styles.cellNote}>有独立草稿</small>}</>
    } },
    { title: '状态', width: '13%', align: 'center', render: (_, course) => <Tag className={styles.statusTag}>{readOnly ? sharedCourseStatus(course) : course.status === 'disabled' ? '已停用' : course.versions.length ? (course.draft ? '可用 · 有草稿' : '可用') : '草稿'}</Tag> },
    { title: '路线引用', width: '13%', align: 'center', render: (_, course) => (
      <Button onClick={() => setRefsId(course.course_id)}>{referencingRoutes(snapshot.routes, course.course_id).length} 条路线</Button>
    ) },
    { title: '操作', width: '26%', align: 'center', render: (_, course) => {
      if (readOnly) return <Button size="small" onClick={() => selectSharedCourse(course.course_id)}>查看详情</Button>
      const canDelete = course.draft && !course.versions.length && !referencingRoutes(snapshot.routes, course.course_id).length
      const stopped = course.status === 'disabled'
      return <Space size={5} wrap>
        <Button size="small" onClick={() => setHistoryId(course.course_id)}>查看版本</Button>
        <Button size="small" disabled={blocked || !currentContent(course)} onClick={() => void copyCourse(course)}>复制</Button>
        <Popconfirm title={stopped ? '启用这门课程？' : '停用这门课程？'}
          description={stopped ? '启用后，已有的可用版本可以再次被路线选用。' : '停用后不能新增路线引用，已有引用及内容版本继续保留。'}
          okText={stopped ? '启用' : '停用'} cancelText="取消" disabled={blocked}
          onConfirm={() => mutate('status', () => repo.setCourseDisabled(course.course_id, !stopped), stopped ? '课程已启用。' : '课程已停用。')}>
          <Button size="small" disabled={blocked}>{stopped ? '启用' : '停用'}</Button>
        </Popconfirm>
        {canDelete && <Popconfirm title="删除课程草稿？" description="删除后无法恢复。" okText="删除" cancelText="取消" okButtonProps={{ danger: true }} disabled={blocked} onConfirm={() => deleteCourse(course)}>
          <Button danger disabled={blocked}>删除</Button>
        </Popconfirm>}
      </Space>
    } },
  ]

  return (
    <section className={styles.page} aria-label="课程库">
      <header className={styles.pageHeader}>
        <h1 className={styles.title}>{sharedId ? '课程详情' : editor ? (editor.isNew ? '新建独立课程' : '编辑课程内容') : '课程库'}</h1>
        <div className={styles.headerActions}>
          {invalidEntry && returnToRoute && <Button onClick={() => returnToRoute()}>返回路线</Button>}
          {!editor && !sharedId && !invalidEntry && <Button type="primary" icon={<PlusOutlined />}
            disabled={blocked || (readOnly && !onCreateShared)} onClick={readOnly ? onCreateShared : () => showEditor()}>新建课程</Button>}
          {headerActions}
        </div>
      </header>
      {invalidEntry && <Alert showIcon type="warning" title="课程已不存在，请返回路线重新选择。" />}
      {operationError && <Alert showIcon type="error" title={operationError} action={needsRefresh ?
        <Button size="small" loading={activeAction === 'refresh'} onClick={() => void retryRefresh()}>重试刷新</Button> : undefined} />}
      {success && !operationError && <Alert showIcon type="success" title={success} closable onClose={() => setSuccess('')} />}
      {sharedId ? (
        <>
          <div className={styles.editBar}>
            <span className={styles.note}>共享课程 · 只读 · 内容版本未提供</span>
            <Button icon={<ArrowLeftOutlined />} onClick={() => selectSharedCourse(undefined)}>返回课程库</Button>
          </div>
          <div tabIndex={0} role="region" aria-label="课程详情正文" className={styles.editorRegion}>
            {sharedCourse?.databaseContent ? <SharedCourseDetails key={sharedId} content={sharedCourse.databaseContent} /> :
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无该课程详情" />}
          </div>
        </>
      ) : editor ? (
        <>
          <div className={styles.editBar}>
            <span className={styles.note} aria-live="polite">{dirty ? '有未保存修改' : '未修改'} · {editor.source}</span>
            <Space wrap>
              <Button icon={<ArrowLeftOutlined />} onClick={closeEditor} disabled={blocked}>{returnToRoute ? '返回路线' : '取消'}</Button>
              <Button disabled={blocked} loading={activeAction === 'draft'} onClick={() => void save('draft')}>保存课程草稿</Button>
              <Button type="primary" disabled={blocked} loading={activeAction === 'version'} onClick={() => void save('version')}>保存为可用版本</Button>
            </Space>
          </div>
          {(hasEditorRefs || entry?.version !== undefined) && <div className={styles.versionNote}>
            <span>{entry?.version !== undefined && ('路线引用 v' + entry.version + ' · ')}正在编辑：{editor.source}。路线引用需单独更新。</span>
            <Button onClick={() => setRefsId(editor.id)}>查看引用</Button>
          </div>}
          <div tabIndex={0} role="region" aria-label="独立课程编辑正文" ref={validationAlert} className={styles.editorRegion}>
            <CourseEditor key={editor.id} repo={repo} content={editor.content} initialChapterId={entry?.chapterId} disabled={blocked} validationMode={validationMode}
              periodOptions={[...new Set(snapshot.routes.flatMap(({ draft, published }) => [draft?.period, published?.period])
                .flatMap((period) => period?.trim() ? [period.trim()] : []))]} onChange={(content) => {
              setEditor({ ...editor, content })
              onDirty(JSON.stringify(content) !== JSON.stringify(editor.initial))
            }} />
          </div>
        </>
      ) : !invalidEntry && (
        <section className={styles.catalog} aria-label="课程目录">
          <div className={styles.filters}>
            <Input type="search" value={query} prefix={<SearchOutlined />} aria-label="搜索课程名称" placeholder="搜索课程名称" onChange={(event) => { setQuery(event.target.value); resetTableScroll() }} />
            <Select aria-label="课程状态" placeholder="全部状态" allowClear value={status} onChange={(value) => { setStatus(value); resetTableScroll() }} options={readOnly ? sharedStatuses.map((value) => ({ value, label: value })) : [
              { value: 'draft', label: '有草稿' }, { value: 'available', label: '可用' }, { value: 'disabled', label: '已停用' },
            ]} />
          </div>
          <div tabIndex={0} role="region" aria-label="课程列表" ref={tableRegion} className={styles.tableRegion}>
            <Table rowKey="course_id" size="middle" tableLayout="fixed" columns={columns} dataSource={filtered} pagination={false}
              locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={snapshot.courses.length ? '没有符合条件的课程' : '暂无课程'} /> }} />
          </div>
          <p className={styles.catalogNote}>{readOnly ? '共享课程可查看详情，暂不支持编辑、复制、启停或删除。' : '草稿独立保存，可用版本供路线引用。只有没有路线依赖、从未生成可用版本的草稿可删除。'}</p>
        </section>
      )}
      <Modal title="路线引用" open={Boolean(refsId)} onCancel={() => setRefsId(undefined)} footer={null} destroyOnHidden>
        {refs.length ? <ul>{refs.map((route) => (
          <li key={route.route_id}>{route.draft?.name || route.published?.name || '未命名路线'}</li>
        ))}</ul> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无路线引用" />}
      </Modal>
      <Modal title={((history && currentContent(history)?.name) || '课程') + ' · 版本历史'}
        open={Boolean(history)} onCancel={() => setHistoryId(undefined)} footer={null} destroyOnHidden width={680}>
        {history && <VersionHistory key={history.course_id} course={history} />}
      </Modal>
    </section>
  )
}

/** 根据数据库状态展示课程，不从演示版本推断。 */
function sharedCourseStatus(course: CourseRecord) {
  const status = course.databaseStatus?.trim()
  switch (status) {
    case 'active':
    case 'available': return '可用'
    case 'disabled': return '已停用'
    case 'draft': return '草稿'
    default: return status || '未提供'
  }
}

/** 按课程编辑器的基本信息、章节目录和任务页布局展示共享课程。 */
function SharedCourseDetails({ content }: { content: CourseContent }) {
  const id = useId()
  const [chapterId, setChapterId] = useState<string>()
  const chapterIndex = content.chapters.findIndex((item) => item.chapter_id === chapterId)
  const chapter = content.chapters[chapterIndex]
  const taskCount = content.chapters.reduce((count, item) => count + item.tasks.length, 0)
  const name = content.name || '未命名课程'

  function openChapter(nextId?: string) {
    setChapterId(nextId)
    document.getElementById(id)?.closest('[role="region"]')?.scrollTo({ top: 0 })
  }

  const basicInfo = (
    <details key={chapter ? 'task-info' : 'directory-info'} className={styles.courseInfo} open={!chapter}>
      <summary>课程基本信息</summary>
      <div className={styles.courseFields}>
        <p className={styles.note}>共享课程 · {content.chapters.length} 章 · {taskCount} 项任务</p>
        <dl className={styles.sharedFields}>
          <div><dt>课程名称</dt><dd>{name}</dd></div>
          <div><dt>课程等级</dt><dd>{content.level || '未提供'}</dd></div>
          <div><dt>适用期次</dt><dd>{content.cohort_ids?.join('、') || '未提供'}</dd></div>
          <div><dt>课程简介</dt><dd>{content.description || '未提供'}</dd></div>
          {content.material_notes && <div><dt>学习材料说明</dt><dd>{content.material_notes}</dd></div>}
        </dl>
      </div>
    </details>
  )

  return (
    <div id={id} className={styles.editorBody}>
      {!chapter ? (
        <>
          {basicInfo}
          <section className={styles.chapterDirectory} aria-labelledby={id + '-chapters'}>
            <h2 id={id + '-chapters'}>课程章节 <small className={styles.note}>共 {content.chapters.length} 章 · {taskCount} 项任务</small></h2>
            {content.chapters.length ? <ul className={styles.chapterList}>
              {content.chapters.map((item) => <li key={item.chapter_id} className={styles.sharedChapterRow}>
                <button type="button" className={styles.chapterButton} onClick={() => openChapter(item.chapter_id)}>
                  <span className={styles.number}>{item.displayNo || item.no}</span>
                  <strong>{item.name || '未命名章节'}</strong>
                </button>
                <span className={styles.note}>{item.tasks.length} 项任务</span>
              </li>)}
            </ul> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无章节" />}
          </section>
          <section className={styles.resourcePanel} aria-labelledby={id + '-materials'}>
            <h3 id={id + '-materials'}>课程资料</h3>
            {content.materials?.length ? <ul className={styles.resourceList}>
              {content.materials.map((material, index) => {
                const url = safeResourceUrl(material.url ?? undefined)
                return <li key={index}>
                  {url ? <a href={url} target="_blank" rel="noopener noreferrer">{material.name}</a> :
                    <><span>{material.name}</span><small className={styles.note}>暂无可打开的链接</small></>}
                </li>
              })}
            </ul> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无课程资料" />}
          </section>
        </>
      ) : (
        <>
          <header className={styles.taskHeader}>
            <Button icon={<ArrowLeftOutlined />} onClick={() => openChapter()}>返回课程章节</Button>
            <div className={styles.taskHeading}>
              <p className={styles.note}>{name} / 章节 {chapter.displayNo || chapter.no} · 共 {content.chapters.length} 章</p>
              <h2>{chapter.name || '未命名章节'}</h2>
            </div>
            <Space size={6} wrap>
              <Button disabled={chapterIndex === 0} onClick={() => openChapter(content.chapters[chapterIndex - 1]?.chapter_id)}>上一章</Button>
              <Button disabled={chapterIndex === content.chapters.length - 1} onClick={() => openChapter(content.chapters[chapterIndex + 1]?.chapter_id)}>下一章</Button>
            </Space>
          </header>
          <section className={styles.taskPanel} aria-labelledby={id + '-tasks'}>
            {chapter.description && <div className={styles.chapterPoints}><strong>本章要点</strong><p>{chapter.description}</p></div>}
            <h3 id={id + '-tasks'}>本章任务 <small className={styles.note}>共 {chapter.tasks.length} 项</small></h3>
            {chapter.tasks.length ? <ul className={styles.chapterList}>
              {chapter.tasks.map((task) => <li key={task.task_id} className={styles.sharedTaskRow}>
                <span className={styles.number}>{task.displayNo || task.no}</span>
                <div className={styles.sharedTaskDetails}>
                  <div className={styles.taskLabel}>
                    <strong>{task.name || '未命名任务'}</strong>
                    {task.estimated_minutes > 0 && <small className={styles.duration}>{task.estimated_minutes} 分钟</small>}
                    <small className={styles.note}>{task.counts_toward_progress ? '计入学习进度' : '不计入学习进度'}</small>
                  </div>
                  {task.description && <p className={styles.description}>{task.description}</p>}
                </div>
              </li>)}
            </ul> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="本章暂无任务" />}
          </section>
          {basicInfo}
        </>
      )}
    </div>
  )
}

/** 只读查看历史版本中的基本信息、章节和任务。 */
function VersionHistory({ course }: { course: CourseRecord }) {
  const versions = [...course.versions].sort((a, b) => b.version - a.version)
  const [selection, setSelection] = useState(versions[0]?.version)
  const version = versions.find((item) => item.version === selection) ?? versions[0]
  if (!version) return <Empty description="暂无可用版本" />
  const content = editorContent(version.content)

  return (
    <div className={styles.stack}>
      <div className={styles.bar}>
        <Typography.Text type="secondary">历史版本内容只读。</Typography.Text>
        <Select aria-label="查看课程版本" value={version.version} onChange={setSelection} options={versions.map(({ version }) => ({ value: version, label: 'v' + version }))} />
      </div>
      <div className={styles.preview}>
        <Typography.Text strong>{content.name}</Typography.Text>
        {content.description && <p className={styles.description}>{content.description}</p>}
        {content.material_notes && <p className={styles.description}>学习材料说明：{content.material_notes}</p>}
        <Space wrap>
          {safeResourceUrl(content.web_url) && <Button href={safeResourceUrl(content.web_url)} target="_blank" rel="noopener noreferrer">网课</Button>}
          {safeResourceUrl(content.disk_url) && <Button href={safeResourceUrl(content.disk_url)} target="_blank" rel="noopener noreferrer">网盘</Button>}
        </Space>
      </div>
      {content.chapters.length ? <Collapse key={version.version} items={content.chapters.map((chapter) => ({
        key: chapter.chapter_id,
        label: '第 ' + chapter.no + ' 章 · ' + chapter.name + '（' + chapter.tasks.length + ' 项任务）',
        children: <>
          {chapter.description && <p className={styles.description}>本章要点：{chapter.description}</p>}
          {chapter.tasks.length ? <ol className={styles.previewTasks}>{chapter.tasks.map((task) => (
          <li key={task.task_id}>
            <Typography.Text strong>{task.name}</Typography.Text>
            <p>{task.estimated_minutes} 分钟 · {task.counts_toward_progress ? '计入学习进度' : '不计入学习进度'}</p>
            {task.description && <p className={styles.description}>{task.description}</p>}
          </li>
        ))}</ol> : <Typography.Text type="secondary">本章暂无任务。</Typography.Text>}
        </>,
      }))} /> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无章节" />}
    </div>
  )
}
