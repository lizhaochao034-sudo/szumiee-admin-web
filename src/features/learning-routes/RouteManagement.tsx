import { DownOutlined, EllipsisOutlined, PlusOutlined } from '@ant-design/icons'
import { Alert, Button, Dropdown, Empty, Input, Modal, Select, Spin, Typography } from 'antd'
import type { ReactNode } from 'react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { LearningRepository, LearningSnapshot, RouteAudience, RouteAudienceOptions, RouteContent, RouteRecord } from '../learning-data/types'
import { sharedCoursePeriod } from '../learning-data/sharedCourseRepository'
import { validateRoute } from '../learning-data/validation'
import RouteArrangement, { type RouteArrangementHandle } from './RouteArrangement'
import { AudienceMatchCheck, AudiencePicker } from './RouteAudienceDialogs'
import { studentNames, useAudiencePreview } from './audience-preview'
import './route-management.css'

type Props = {
  snapshot: LearningSnapshot
  repo: LearningRepository
  refresh: () => Promise<void>
  onDirty: (dirty: boolean) => void
  headerActions?: ReactNode
  readOnly?: boolean
  sharedDraftActions?: {
    create: (content: RouteContent) => Promise<RouteRecord>
    save: (id: string, content: RouteContent, expectedUpdatedAt: string) => Promise<RouteRecord>
  }
  selectedRouteId?: string
  onSelectRoute?: (id: string) => void
  onCreateCourse?: (target: { routeId: string; stageId: string }) => void
  onEditCourse?: (target: { courseId: string; chapterId: string; routeId: string; version: number }) => void
  onEditSharedChapter?: (target: { courseId: string; chapterId: string; routeId: string }) => void
  pendingCourse?: { routeId: string; stageId: string; courseId: string; version: number }
  onPendingCourseHandled?: () => void
}
type Editor = { id: string; initial: RouteContent; content: RouteContent; expectedUpdatedAt?: string }
type Preview = { title: string; content: RouteContent }
type Operation = 'draft' | 'publish' | 'delete' | 'create'

const { Text, Title } = Typography
const emptyRoute: RouteContent = { name: '', period: '', description: '', stages: [] }

/** 管理学习路线列表、草稿和独立的本地发布快照。 */
export default function RouteManagement({ snapshot, repo, refresh, onDirty, headerActions, readOnly = false, sharedDraftActions, selectedRouteId, onSelectRoute, onCreateCourse, onEditCourse, onEditSharedChapter, pendingCourse, onPendingCourseHandled }: Props) {
  const [routeId, setRouteId] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [createError, setCreateError] = useState<string>()
  const [arrangementPending, setArrangementPending] = useState(false)
  const arrangement = useRef<RouteArrangementHandle>(null)
  const [infoOpen, setInfoOpen] = useState(false)
  const [draftEditor, setEditor] = useState<Editor | null>(null)
  const shared = Boolean(sharedDraftActions)
  const local = !readOnly && !shared
  const canCreate = local || shared
  const editor = canCreate ? draftEditor : null
  const [preview, setPreview] = useState<Preview | null>(null)
  const [operation, setOperation] = useState<Operation | null>(null)
  const [check, setCheck] = useState<'draft' | 'publish' | null>(null)
  const [notice, setNotice] = useState<{ type: 'success' | 'error' | 'warning'; text: string } | null>(null)
  const [scopeOpen, setScopeOpen] = useState(false)
  const [matchOpen, setMatchOpen] = useState(false)
  const [release, setRelease] = useState<Editor | null>(null)
  const [newCourseSelection, setNewCourseSelection] = useState<{ routeId: string; stageId: string; courseId: string; key: string }>()
  const [options, setOptions] = useState<{ repo: LearningRepository; value?: RouteAudienceOptions; error?: string }>()
  const audienceOptions = options?.repo === repo ? options.value : undefined
  const optionsError = options?.repo === repo ? options.error : undefined
  const dirty = editor !== null && JSON.stringify(editor.initial) !== JSON.stringify(editor.content)
  const busy = operation !== null
  const submitLock = useRef(false)
  const dirtyCallback = useRef(onDirty)

  useLayoutEffect(() => { dirtyCallback.current = onDirty }, [onDirty])
  useLayoutEffect(() => { dirtyCallback.current(canCreate && (dirty || arrangementPending)) }, [canCreate, dirty, arrangementPending])
  useLayoutEffect(() => () => dirtyCallback.current(false), [])

  const requestedRouteId = selectedRouteId ?? routeId
  const activeRoute = snapshot.routes.find((route) => route.route_id === requestedRouteId) ?? snapshot.routes[0]
  const canEdit = activeRoute && (local || Boolean(shared && activeRoute.databaseStatus === 'draft' && activeRoute.updated_at && activeRoute.draft))
  const content = editor?.content
  const displayed = content ?? activeRoute?.draft ?? activeRoute?.published
  const displayedId = editor?.id ?? activeRoute?.route_id
  const focusCourse = newCourseSelection?.routeId === displayedId ? newCourseSelection : undefined
  const errors = content && check === 'publish' ? validateRoute(content, snapshot.courses) : []
  const nameMissing = Boolean(check && content && !content.name.trim())
  const published = editor ? snapshot.routes.find((route) => route.route_id === editor.id)?.published : activeRoute?.published
  const draft = content ?? activeRoute?.draft
  const displayedAudience = useAudiencePreview(repo, displayed?.audience, local && Boolean(displayed))
  const needOptions = local && (scopeOpen || matchOpen || Boolean(preview || release))
  const pendingStage = displayedId === pendingCourse?.routeId
    ? displayed?.stages.find(({ stage_id }) => stage_id === pendingCourse?.stageId) : undefined
  const pendingRecord = snapshot.courses.find(({ course_id }) => course_id === pendingCourse?.courseId)
  const pendingVersion = pendingRecord?.versions.find(({ version }) => version === pendingCourse?.version)
  const canAdd = Boolean(pendingStage && pendingVersion && pendingRecord?.status !== 'disabled' &&
    !displayed?.stages.some(({ courses }) => courses.some(({ course_id }) => course_id === pendingCourse?.courseId)))

  useEffect(() => {
    if (!needOptions) return
    let active = true
    void repo.loadAudienceOptions().then(
      (value) => { if (active) setOptions({ repo, value }) },
      () => { if (active) setOptions({ repo, error: '无法载入样例学校和学员，请关闭后重试。' }) },
    )
    return () => { active = false }
  }, [needOptions, repo])

  function selectRoute(id: string) {
    if (submitLock.current || (id === displayedId && (!onSelectRoute || id === selectedRouteId))) return
    guardArrangement((transform) => {
      if (hasRouteChanges(transform) && !window.confirm('当前路线有未保存的修改。放弃修改并切换路线？')) return
      if (onSelectRoute) onSelectRoute(id)
      else setRouteId(id)
      setEditor(null)
      setCheck(null)
      setNotice(null)
    })
  }

  type Transform = (value: RouteContent) => RouteContent

  function guardArrangement(next: (transform: Transform) => void) {
    if (arrangement.current) arrangement.current.guard(next)
    else next((value) => value)
  }

  function hasRouteChanges(transform: Transform) {
    return editor && JSON.stringify(editor.initial) !== JSON.stringify(transform(editor.content))
  }

  function openCreate() {
    if (submitLock.current) return
    guardArrangement(() => {
      setCreateError(undefined)
      setCreateOpen(true)
    })
  }

  function switchEditor(record?: RouteRecord) {
    if (submitLock.current || !record || !canEdit) return
    const initial = record.draft ?? record.published ?? emptyRoute
    setRouteId(record.route_id)
    setEditor({ id: record.route_id, initial, content: initial, expectedUpdatedAt: record.updated_at })
    setCheck(null)
    setNotice(null)
  }

  function exitEditor() {
    if (submitLock.current) return
    guardArrangement((transform) => {
      if (hasRouteChanges(transform) && !window.confirm('当前路线有未保存的修改。放弃修改并退出编辑？')) return
      setEditor(null)
      setCheck(null)
      setNotice(null)
    })
  }

  function edit(transform: (content: RouteContent) => RouteContent) {
    if (submitLock.current) return
    setEditor((current) => current && { ...current, content: transform(current.content) })
  }

  async function perform(mode: Operation, commit: () => Promise<void>, afterCommit: () => void, text: string) {
    if (!local || submitLock.current) return
    submitLock.current = true
    setOperation(mode)
    setNotice(null)
    try {
      await commit()
      afterCommit()
      // 写入成功后立即更新编辑基线，以免因列表刷新失败而重复提交。
      try {
        await refresh()
        setNotice({ type: 'success', text })
      } catch {
        setNotice({ type: 'warning', text: text + ' 列表刷新失败，请重新进入工作区查看。' })
      }
    } catch (error) {
      setNotice({ type: 'error', text: error instanceof Error ? error.message : '操作未完成，请重试。' })
    } finally {
      submitLock.current = false
      setOperation(null)
    }
  }

  function save(mode: 'draft' | 'publish') {
    if (!editor || submitLock.current || (mode === 'publish' && !local)) return
    guardArrangement((transform) => {
      // 应用与保存可能处在同一次 React 更新中，提交时直接使用应用后的内容。
      const source = { ...editor, content: transform(editor.content) }
      setCheck(mode)
      setNotice(null)
      if (!source.content.name.trim() || (mode === 'publish' && validateRoute(source.content, snapshot.courses).length)) return
      if (mode === 'publish') {
        setRelease(source)
        return
      }
      commit(source, mode)
    })
  }

  function commit(source: Editor, mode: 'draft' | 'publish') {
    const { id, content } = source
    if (sharedDraftActions && mode === 'draft' && source.expectedUpdatedAt) {
      const stamp = source.expectedUpdatedAt
      void writeShared('draft', () => sharedDraftActions.save(id, content, stamp))
      return
    }
    void perform(mode, () => repo.saveRoute(id, content, mode), () => {
      setCheck(null)
      setRouteId(id)
      if (mode === 'publish') {
        setRelease(null)
        setEditor(null)
        setPreview({ title: '已发布预览', content })
      } else {
        setEditor({ id, content, initial: content })
      }
    }, mode === 'publish' ? '路线已在本地发布。' : '路线草稿已保存。')
  }

  /** 使用服务端返回的规范草稿和并发标记作为再次编辑的基线。 */
  async function writeShared(mode: 'create' | 'draft', write: () => Promise<RouteRecord>) {
    if (submitLock.current) return
    submitLock.current = true
    setOperation(mode)
    setCreateError(undefined)
    setNotice(null)
    try {
      const record = await write()
      if (!record.draft || !record.updated_at || record.databaseStatus !== 'draft') {
        throw new Error('未返回可编辑的路线草稿，请重新打开工作区确认保存结果。')
      }
      setRouteId(record.route_id)
      if (mode === 'create') onSelectRoute?.(record.route_id)
      setEditor({ id: record.route_id, initial: record.draft, content: record.draft, expectedUpdatedAt: record.updated_at })
      setCheck(null)
      setCreateOpen(false)
      setNotice({ type: 'success', text: mode === 'create' ? '学习路线已创建并保存为草稿。' : '路线草稿已保存。' })
    } catch (error) {
      const text = error instanceof Error ? error.message : '操作未完成，请重试。'
      if (mode === 'create') setCreateError(text)
      else setNotice({ type: 'error', text })
    } finally {
      setOperation(null)
      submitLock.current = false
    }
  }

  function applyAudience(audience: RouteAudience) {
    if (displayed && displayedId && !submitLock.current && JSON.stringify(displayed.audience) !== JSON.stringify(audience) &&
      (displayed.audience || Object.values(audience).some((ids) => ids.length))) {
      setEditor({ id: displayedId, initial: editor?.initial ?? displayed, content: { ...displayed, audience } })
      setNotice(null)
    }
    setScopeOpen(false)
  }

  function addPendingCourse() {
    if (!pendingCourse || !pendingStage || !displayed || !canAdd || submitLock.current) return
    const { routeId: id, stageId, courseId, version } = pendingCourse
    const stages = displayed.stages.map((stage) => stage.stage_id === stageId
      ? { ...stage, courses: [...stage.courses, { course_id: courseId, version, prerequisite_id: null }] }
      : stage)
    setEditor({ id, initial: editor?.initial ?? displayed, content: { ...displayed, stages } })
    setNewCourseSelection({ routeId: id, stageId, courseId, key: crypto.randomUUID() })
    setNotice({ type: 'success', text: '课程已添加到路线草稿。请保存或发布路线。' })
    onPendingCourseHandled?.()
  }

  function remove(record: RouteRecord) {
    const name = record.draft?.name || record.published?.name || '未命名路线'
    if (!window.confirm('确定删除「' + name + '」？草稿和已发布内容都将被删除，此操作无法撤销。')) return
    void perform('delete', () => repo.deleteRoute(record.route_id), () => {}, '路线已删除。')
  }

  return <section className="learning-routes" aria-label="路线管理">
    <header className="lr-header">
      <h1>学习路线</h1>
      <div className="lr-header-actions">{headerActions}</div>
    </header>
    <div className="lr-toolbar">
      <nav className="lr-route-switcher" aria-label="具体学习路线">
        <div className="lr-route-tabs">
          {snapshot.routes.map((route) => {
            const name = (editor?.id === route.route_id ? editor.content.name : route.draft?.name || route.published?.name) || '未命名路线'
            return <button key={route.route_id} type="button" aria-pressed={displayedId === route.route_id}
              title={name} disabled={busy} onClick={() => selectRoute(route.route_id)}>{name}</button>
          })}
          {editor && !snapshot.routes.some((route) => route.route_id === editor.id) &&
            <span className="lr-new-route-tab">{editor.content.name || '新路线草稿'}</span>}
        </div>
        <Button className="lr-new-route" icon={<PlusOutlined />} disabled={!canCreate || busy} aria-label="新建学习路线" title="新建学习路线" onClick={openCreate} />
      </nav>
      {displayed && <div className="lr-tools">
        {!shared && <Button disabled={!local || busy} onClick={() => setScopeOpen(true)}>适用学员{local && displayedAudience?.value ? ' · ' + displayedAudience.value.matchedStudentIds.length + '人' : ''}</Button>}
        <Dropdown trigger={['click']} menu={{ items: [
          { key: 'published', label: published ? '已发布预览' : '尚未发布', disabled: !published },
          { key: 'draft', label: '草稿预览', disabled: !draft },
        ], onClick: ({ key }) => {
          const data = key === 'published' ? published : draft
          if (data) setPreview({ title: key === 'published' ? '已发布预览' : '草稿预览', content: data })
        } }}><Button disabled={busy}>预览 <DownOutlined /></Button></Dropdown>
        {editor ? <>
          <span className="lr-draft-state" aria-live="polite">{dirty ? '草稿有未保存修改' : '编辑草稿'}</span>
          <Button disabled={busy} onClick={exitEditor}>退出</Button>
          <Button type={shared ? 'primary' : 'default'} loading={operation === 'draft'} disabled={busy} onClick={() => save('draft')}>保存草稿</Button>
          {local && <Button type="primary" loading={operation === 'publish'} disabled={busy} onClick={() => save('publish')}>发布</Button>}
        </> : <Button type="primary" disabled={!canEdit || busy} onClick={() => switchEditor(activeRoute)}>编辑路线</Button>}
        <Dropdown trigger={['click']} menu={{ items: [
          { key: 'info', label: '路线信息' },
          ...(!shared ? [{ key: 'match', label: '匹配检查', disabled: !local }] : []),
          ...(!shared && !editor && activeRoute ? [{ key: 'delete', label: '删除整条路线', danger: true, disabled: readOnly }] : []),
        ], onClick: ({ key }) => {
          if (key === 'info') setInfoOpen(true)
          if (local && key === 'match') setMatchOpen(true)
          if (local && key === 'delete' && activeRoute) remove(activeRoute)
        } }}><Button disabled={busy}>更多 <EllipsisOutlined /></Button></Dropdown>
      </div>}
    </div>
    {notice && <Alert showIcon type={notice.type} title={notice.text} />}
      {(errors.length > 0 || nameMissing) && <Alert type="error" showIcon title={check === 'publish' ? '请修正以下问题后发布' : '无法保存草稿'}
        description={<ul className="lr-errors">{(errors.length ? errors : ['请填写路线名称。']).map((error) => <li key={error}>{error}</li>)}</ul>} />}
    {displayed ? <RouteArrangement ref={arrangement} onPendingChange={setArrangementPending} key={focusCourse?.key ?? displayedId} content={displayed} courses={snapshot.courses} edit={editor ? edit : undefined}
      readOnly={shared ? !canEdit && !editor : readOnly} shared={shared} disabled={busy} selection={focusCourse}
      onCreateCourse={local && displayedId && onCreateCourse ? (stageId) => onCreateCourse({ routeId: displayedId, stageId }) : undefined}
      enableEdit={canEdit && !editor && activeRoute ? () => switchEditor(activeRoute) : undefined}
      onEditSharedChapter={displayedId && onEditSharedChapter ? (target) => onEditSharedChapter({ ...target, routeId: displayedId }) : undefined}
      onEditChapter={local && displayedId && onEditCourse ? (target) => onEditCourse({ ...target, routeId: displayedId }) : undefined} />
      : <div className="lr-empty"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无学习路线">
        <Button type="primary" disabled={!canCreate || busy} onClick={openCreate}>新建路线</Button>
      </Empty></div>}
    {local && scopeOpen && <AudiencePicker current={displayed?.audience} repo={repo} options={audienceOptions} optionsError={optionsError}
      close={() => setScopeOpen(false)} confirm={applyAudience} />}
    {local && matchOpen && <AudienceMatchCheck routes={snapshot.routes} repo={repo} options={audienceOptions} optionsError={optionsError}
      close={() => setMatchOpen(false)} onFeedback={(studentId, text) => {
        const student = audienceOptions?.students.find(({ id }) => id === studentId)
        setMatchOpen(false)
        setNotice({ type: 'success', text: '已记录本次人工核对线索 · ' + (student?.name ?? studentId) + '：' + text })
      }} />}
    {local && release && <ReleaseDialog content={release.content} published={published} repo={repo} options={audienceOptions} optionsError={optionsError}
      busy={busy} close={() => setRelease(null)} confirm={() => {
        if (editor?.id === release.id && !validateRoute(release.content, snapshot.courses).length) commit(release, 'publish')
        else setRelease(null)
      }} />}
    {local && pendingCourse && <Modal open centered title="添加新课程到本路线" cancelText="暂不添加" okText="添加到本路线草稿"
      onCancel={onPendingCourseHandled} onOk={addPendingCourse} okButtonProps={{ disabled: !canAdd || busy }}>
      {canAdd ? <>
        <Title level={4}>{pendingVersion?.content.name} · v{pendingCourse.version}</Title>
        <p>{displayed?.name || '未命名路线'} · {pendingStage?.level}</p>
        <p className="lr-dialog-note">课程已独立保存。添加后仍需保存或发布路线。</p>
      </> : <Alert showIcon type="warning" title="当前路线或课程已变化" description="课程保留在课程库，可返回路线后重新选择。" />}
    </Modal>}
    {canCreate && createOpen && <CreateRouteDialog routes={snapshot.routes} busy={busy} shared={shared} serverError={createError} close={() => setCreateOpen(false)} create={(next) => {
      if (dirty && !window.confirm('当前路线有未保存的修改。放弃修改并创建新路线？')) return
      if (sharedDraftActions) {
        void writeShared('create', () => sharedDraftActions.create(next))
        return
      }
      const id = crypto.randomUUID()
      void perform('create', () => repo.saveRoute(id, next, 'draft'), () => {
        setCreateOpen(false)
        setRouteId(id)
        setEditor({ id, content: next, initial: next })
        setCheck(null)
      }, '学习路线已创建并保存为草稿。')
    }} />}
    <Modal open={infoOpen} title="路线信息" onCancel={() => setInfoOpen(false)} footer={<Button onClick={() => setInfoOpen(false)}>完成</Button>} destroyOnHidden>
      {content ?
        <div className="lr-fields">
          <label>路线名称 <span className="lr-required">*</span><Input required disabled={busy} status={nameMissing ? 'error' : undefined} maxLength={200} value={content.name} placeholder="例如：初阶学习路线" onChange={(event) => edit((value) => ({ ...value, name: event.target.value }))} /></label>
          <label>适用期次 {!shared && <span className="lr-required">*</span>}<Input required={!shared} disabled={busy || shared} status={check === 'publish' && !content.period.trim() ? 'error' : undefined} value={content.period} placeholder="例如：2026-01" onChange={(event) => edit((value) => ({ ...value, period: event.target.value }))} /></label>
          <label className="lr-full-width">路线说明<Input.TextArea maxLength={shared ? 2000 : undefined} disabled={busy} value={content.description} autoSize={{ minRows: 2, maxRows: 5 }} onChange={(event) => edit((value) => ({ ...value, description: event.target.value }))} /></label>
        </div>
        : displayed && <div className="lr-info-summary">
          <Title level={4}>{displayed.name || '未命名路线'}</Title>
          <Text type="secondary">{displayed.period || '未设置期次'}</Text>
          {displayed.description && <div className="lr-description">{displayed.description}</div>}
        </div>}
    </Modal>
    <Modal open={preview !== null} title={preview?.title} onCancel={() => setPreview(null)} footer={<Button onClick={() => setPreview(null)}>关闭</Button>} width={960} destroyOnHidden>
      {preview && <div className="learning-routes lr-preview">
        <div>
          <Title level={4}>{preview.content.name || '未命名路线'}</Title>
          <Text type="secondary">{preview.content.period || '未设置期次'}</Text>
          {preview.content.description && <div className="lr-description">{preview.content.description}</div>}
        </div>
        {local && <PreviewAudience repo={repo} content={preview.content} options={audienceOptions} />}
        <RouteArrangement key={preview.title} content={preview.content} courses={snapshot.courses} readOnly={readOnly} />
      </div>}
    </Modal>
  </section>
}

/** 创建独立的路线草稿，记录适用期次并可复用已有路线安排。 */
function CreateRouteDialog({ routes, busy, shared, serverError, close, create }: {
  routes: RouteRecord[]; busy: boolean; shared: boolean; serverError?: string; close: () => void; create: (content: RouteContent) => void
}) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [sourceId, setSourceId] = useState('')
  const [period, setPeriod] = useState<string>(shared ? sharedCoursePeriod : '')
  const [checked, setChecked] = useState(false)
  const trimmedName = name.trim()
  const duplicate = routes.some(({ draft, published }) =>
    [draft?.name, published?.name].some((existing) => existing?.trim() === trimmedName))
  const error = !trimmedName ? '请填写路线名称。' : duplicate ? '路线名称已存在。' : undefined
  const sources = routes.flatMap(({ route_id, draft, published }) => {
    const source = draft ?? published
    return source && (!shared || source.period === period) ? [{ value: route_id, label: '复用「' + source.name + '」的安排', source }] : []
  })

  function submit() {
    if (busy) return
    setChecked(true)
    if (error) return
    const source = sources.find(({ value }) => value === sourceId)?.source
    const stages = source ? source.stages.map((stage) => ({ ...stage,
      stage_id: crypto.randomUUID(), courses: stage.courses.map((course) => shared
        ? { ...course, version: 0, prerequisite_id: null } : { ...course }),
    })) : [{ stage_id: crypto.randomUUID(), level: '初阶' as const, courses: [] }]
    create({ ...emptyRoute, name: trimmedName, period: period.trim(), description: description.trim(), stages })
  }

  return <Modal open centered width={600} className="lr-create-modal" title="新增学习路线"
    cancelText="取消" okText="创建路线" onCancel={busy ? undefined : close} onOk={submit}
    keyboard={!busy} mask={{ closable: !busy }} closable={!busy} confirmLoading={busy} cancelButtonProps={{ disabled: busy }}>
    <form className="lr-create-fields" onSubmit={(event) => { event.preventDefault(); submit() }}>
      {serverError && <Alert showIcon type="error" title={serverError} />}
      <label>路线名称<Input autoFocus maxLength={200} disabled={busy} value={name}
        status={checked && error ? 'error' : undefined} aria-invalid={Boolean(checked && error)}
        onChange={(event) => setName(event.target.value)} /></label>
      {checked && error && <span className="lr-create-error" role="alert">{error}</span>}
      <label>创建方式<Select aria-label="创建方式" disabled={busy} value={sourceId}
        onChange={setSourceId} options={[{ value: '', label: '新建空白路线' }, ...sources]} /></label>
      <label>适用期次<Input placeholder="例如：2026-01" readOnly={shared} disabled={busy} value={period}
        onChange={(event) => setPeriod(event.target.value)} /></label>
      <label>路线说明<Input.TextArea rows={4} maxLength={shared ? 2000 : undefined} disabled={busy} value={description}
        onChange={(event) => setDescription(event.target.value)} /></label>
    </form>
  </Modal>
}

/** 在草稿和已发布预览中显示各自的适用范围。 */
function PreviewAudience({ repo, content, options }: { repo: LearningRepository; content: RouteContent; options?: RouteAudienceOptions }) {
  const result = useAudiencePreview(repo, content.audience)
  return <div className="lr-audience-impact" role="status">
    {result?.value ? <>适用学员 · {result.value.matchedStudentIds.length} 人：{studentNames(result.value.matchedStudentIds, options)}</>
      : result?.error ?? '正在计算适用学员…'}
  </div>
}

/** 发布前核对预计覆盖人员，以及相对于已发布范围的变化。 */
function ReleaseDialog({ content, published, repo, options, optionsError, busy, close, confirm }: {
  content: RouteContent; published?: RouteContent | null; repo: LearningRepository; options?: RouteAudienceOptions; optionsError?: string
  busy: boolean; close: () => void; confirm: () => void
}) {
  const next = useAudiencePreview(repo, content.audience)
  const previous = useAudiencePreview(repo, published?.audience, Boolean(published))
  const error = optionsError ?? next?.error ?? previous?.error
  const nextIds = next?.value?.matchedStudentIds
  const previousIds = published ? previous?.value?.matchedStudentIds : []
  const added = nextIds?.filter((id) => !previousIds?.includes(id)) ?? []
  const removed = previousIds?.filter((id) => !nextIds?.includes(id)) ?? []
  const courses = content.stages.reduce((total, stage) => total + stage.courses.length, 0)
  return <Modal open centered title="发布学习路线" cancelText="继续编辑" okText="确认发布" onCancel={busy ? undefined : close}
    onOk={confirm} keyboard={!busy} mask={{ closable: !busy }} closable={!busy} cancelButtonProps={{ disabled: busy }}
    confirmLoading={busy} okButtonProps={{ disabled: Boolean(error || !options || !nextIds || !previousIds) }}>
    <div className="lr-dialog-fields">
      <Title level={4}>{content.name}</Title>
      <p className="lr-dialog-note">发布将更新本机的学员端预览，包括各阶段的课程引用与适用范围。真实学习记录保持原样。</p>
      {error ? <Alert type="error" showIcon title={error} /> : nextIds && previousIds && options ?
        <div className="lr-audience-impact">
          <strong>共 {courses} 门课程，{nextIds.length} 位适用学员（排除优先）</strong>
          <div>预计适用：{studentNames(nextIds, options)}</div>
          {added.length > 0 && <div>新增 {added.length} 人：{studentNames(added, options)}</div>}
          {removed.length > 0 && <div>移出 {removed.length} 人：{studentNames(removed, options)}</div>}
          {next?.value && next.value.excludedStudentIds.length > 0 && <div>排除优先：{studentNames(next.value.excludedStudentIds, options)}</div>}
        </div> : <Spin />}
    </div>
  </Modal>
}
