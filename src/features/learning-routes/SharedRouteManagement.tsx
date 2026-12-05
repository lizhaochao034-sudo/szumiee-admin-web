/**
 * @fileoverview 共享路线的管理工作区：切换路线、编辑服务端草稿、维护适用名单并发布版本。
 *
 * 详情与写操作全部走 ../learning-data/sharedRoutePublication.ts 的接口（读取名单、保存名单、
 * 发布路线），写入后以服务端返回的规范草稿作为编辑基线。写入入口由外层传入的
 * sharedDraftActions 决定，缺席时整个工作区只读；路线编排复用 RouteArrangement。
 */

import { DownOutlined, EllipsisOutlined, PlusOutlined } from '@ant-design/icons'
import { Alert, Button, Dropdown, Empty, Input, Modal, Spin, Typography } from 'antd'
import type { ReactNode } from 'react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CourseRecord, LearningSnapshot, RouteContent, RouteRecord } from '../learning-data/types'
import { sharedRoutePublication, type SharedRouteRecipients } from '../learning-data/sharedRoutePublication'
import { sharedCoursePeriod } from '../learning-data/sharedCourseRepository'
import RouteArrangement, { type RouteArrangementHandle } from './RouteArrangement'
import SharedRouteRecipientsDialog from './SharedRouteRecipientsDialog'
import CreateRouteDialog from './RouteDraftDialog'
import { SharedPublishDialog } from './SharedRoutePublishDialog'
import LearningPageHeader from '../../pages/learning/LearningPageHeader'
import './route-management.css'

/**
 * 共享路线工作区的输入契约。
 *
 * snapshot 只提供路线与课程摘要，完整内容经 loadRoute 补齐；detailPending 与 detailError
 * 由调用方维护，用于在详情未就绪时阻止编辑、预览与发布。sharedDraftActions 缺席即只读。
 */
export type SharedRouteManagementProps = {
  snapshot: LearningSnapshot
  onDirty: (dirty: boolean) => void
  headerActions?: ReactNode
  sharedDraftActions?: {
    create: (content: RouteContent) => Promise<RouteRecord>
    save: (id: string, content: RouteContent, expectedUpdatedAt: string, persistedStageIds: ReadonlySet<string>) => Promise<RouteRecord>
  }
  selectedRouteId?: string
  onSelectRoute?: (id: string) => void
  onCreateCourse?: (target: { routeId: string; stageId: string }) => void
  onEditSharedChapter?: (target: { courseId: string; chapterId: string; routeId: string }) => void
  detailPending?: boolean
  detailError?: string
  retryDetail?: () => void
  loadRoute?: (routeId: string, signal: AbortSignal) => Promise<RouteRecord>
  loadCourse?: (courseId: string, signal: AbortSignal) => Promise<CourseRecord>
}

/** 服务端草稿的编辑状态，expectedUpdatedAt 用于保存时的并发校验。 */
type Editor = { id: string; initial: RouteContent; content: RouteContent; expectedUpdatedAt: string }
/** 只读预览弹窗的标题与内容。 */
type Preview = { title: string; content: RouteContent }
/** 正在进行的写操作，用于按钮 loading 与全局禁用。 */
type Operation = 'draft' | 'publish' | 'create'
const { Text, Title } = Typography

/**
 * 管理共享路线的草稿、编排与发布。
 *
 * 路线摘要用于列表导航；首次选中仅有摘要的路线时，调用方须同步置位 detailPending，并在
 * 详情加载成功后把完整内容合入 snapshot，否则编辑、预览与发布入口都保持禁用。创建与保存
 * 都以服务端返回的规范草稿作为新的编辑基线，发布则依赖打开确认框时记下的草稿更新时间与名单版本。
 *
 * @param props 路线列表与课程摘要、写入接口、导航回调及详情加载状态。
 */
export default function SharedRouteManagement({ snapshot, onDirty, headerActions, sharedDraftActions, selectedRouteId,
  onSelectRoute, onCreateCourse, onEditSharedChapter, detailPending, detailError, retryDetail, loadRoute, loadCourse }: SharedRouteManagementProps) {
  const [routeId, setRouteId] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [createError, setCreateError] = useState<string>()
  const [arrangementPending, setArrangementPending] = useState(false)
  const arrangement = useRef<RouteArrangementHandle>(null)
  const [infoOpen, setInfoOpen] = useState(false)
  const [draftEditor, setEditor] = useState<Editor | null>(null)
  // 没有写入接口即只读，后面的编辑态判断都以它为前提。
  const canCreate = Boolean(sharedDraftActions)
  // 写入接口被收回时立即丢弃残留的编辑态，保证渲染与写入入口一致。
  const editor = canCreate ? draftEditor : null
  const [preview, setPreview] = useState<Preview | null>(null)
  const [operation, setOperation] = useState<Operation | null>(null)
  const [check, setCheck] = useState<'draft' | null>(null)
  const [notice, setNotice] = useState<{ type: 'success' | 'error' | 'warning'; text: string } | null>(null)
  const [rosterRouteId, setRosterRouteId] = useState<string>()
  const [sharedRelease, setSharedRelease] = useState<{ id: string; stamp: string; revision: string; count: number }>()
  const [recipientResult, setRecipientResult] = useState<{ id: string; value?: SharedRouteRecipients; error?: string }>()
  const [recipientReload, setRecipientReload] = useState(0)
  // 草稿按结构比较判断未保存修改；未应用的编排由 arrangementPending 另行上报。
  const dirty = editor !== null && JSON.stringify(editor.initial) !== JSON.stringify(editor.content)
  const busy = operation !== null
  // 提交锁用 ref 立即生效，避免同一帧内的重复点击绕过异步的 busy 状态。
  const submitLock = useRef(false)
  // 用 ref 转发最新的 onDirty，回调变化不会触发额外的 layout effect。
  const dirtyCallback = useRef(onDirty)

  useLayoutEffect(() => { dirtyCallback.current = onDirty }, [onDirty])
  // 未保存状态包含未应用的课程编排；无写入接口时始终报告为干净。
  useLayoutEffect(() => { dirtyCallback.current(canCreate && (dirty || arrangementPending)) }, [canCreate, dirty, arrangementPending])
  // 卸载时复位，避免离开工作区后仍拦截导航。
  useLayoutEffect(() => () => dirtyCallback.current(false), [])

  // 外部指定优先于内部选择，二者都没有时回退到首条路线。
  const requestedRouteId = selectedRouteId ?? routeId
  // 选中的路线被删除后回退到首条，避免工作区空白。
  const activeRoute = snapshot.routes.find((route) => route.route_id === requestedRouteId) ?? snapshot.routes[0]
  // 详情加载中或加载失败时，编辑、预览与发布都应被阻断。
  const activeDetailReady = !detailPending && !detailError
  // 只有带服务端草稿与更新时间的路线才可编辑，其余只读。
  const canEdit = activeDetailReady && activeRoute && Boolean(sharedDraftActions && activeRoute.databaseStatus === 'draft' && activeRoute.updated_at && activeRoute.draft)
  const content = editor?.content
  // 编辑内容优先于快照，未保存的修改才能持续显示。
  const displayed = content ?? activeRoute?.draft ?? activeRoute?.published
  const displayedId = editor?.id ?? activeRoute?.route_id
  // 写入期间暂停名单主体切换，避免把旧路线的名单带给新的选择。
  const sharedId = !busy ? displayedId : undefined
  // 只采用当前展示路线的名单结果，切换后迟到的响应直接忽略。
  const recipientState = recipientResult?.id === displayedId ? recipientResult : undefined
  const live = Boolean(recipientState?.value?.published_at)
  // 发布校验优先用编辑态记下的更新时间，未进入编辑时退回快照的更新时间。
  const publishStamp = editor?.expectedUpdatedAt ?? activeRoute?.updated_at
  // 名单读取完成时会带回它对应的已发布草稿时间，用来判断草稿是否领先于发布。
  const publishedStamp = recipientState?.value?.published_updated_at
  // 两个时间不同说明草稿在发布之后又保存过，需要重新发布才生效。
  const savedChanges = Boolean(live && publishedStamp && publishStamp && publishedStamp !== publishStamp)
  // 阻断原因按「详情 → 草稿 → 名单」的顺序给出，界面上只显示第一条。
  const publishBlock = !activeDetailReady ? '请等待路线详情加载完成。' :
    dirty || arrangementPending ? '请先保存路线草稿。' :
      !recipientState?.value ? '请先读取适用学员名单。' : undefined
  // 必须存在可发布的草稿更新时间，且路线仍是草稿状态或正在编辑。
  const canPublish = canCreate && (activeRoute?.route_id === displayedId && activeRoute?.databaseStatus === 'draft' || Boolean(editor)) && Boolean(publishStamp)
  // 名称是保存草稿的唯一必填项，和本地版一样在提交后才提示。
  const nameMissing = Boolean(check && content && !content.name.trim())
  const published = editor ? snapshot.routes.find((route) => route.route_id === editor.id)?.published : activeRoute?.published
  const draft = content ?? activeRoute?.draft
  useEffect(() => {
    // 名单随当前展示路线与重读计数刷新，同一路线已有结果时不重复请求。
    if (!sharedId || rosterRouteId === sharedId) return
    const controller = new AbortController()
    // 请求携带 AbortSignal，依赖变化或卸载即取消。
    void sharedRoutePublication.getRecipients(sharedId, controller.signal).then((value) => {
      if (!controller.signal.aborted) setRecipientResult({ id: sharedId, value })
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setRecipientResult({ id: sharedId, error: error instanceof Error ? error.message : '无法读取适用学员名单。' })
    })
    return () => controller.abort()
  }, [sharedId, rosterRouteId, recipientReload])

  /**
   * 切换当前路线。
   *
   * 先让 RouteArrangement 处理未应用的编排，草稿仍有改动时要求确认放弃；确认后清空编辑态、
   * 名单与发布状态。有 onSelectRoute 时由外部切换，否则只改内部选中标识。
   *
   * @param id 要打开的路线标识。
   */
  function selectRoute(id: string) {
    // 正在写入，或点击的正是当前展示路线时直接返回，避免重复确认。
    if (submitLock.current || (id === displayedId && (!onSelectRoute || id === selectedRouteId))) return
    guardArrangement((transform) => {
      if (hasRouteChanges(transform) && !window.confirm('当前路线有未保存的修改。放弃修改并切换路线？')) return
      if (onSelectRoute) onSelectRoute(id)
      else setRouteId(id)
      setEditor(null)
      setRosterRouteId(undefined)
      setSharedRelease(undefined)
      setCheck(null)
      setNotice(null)
    })
  }

// 编排转换：接收当前路线内容，返回应用课程调整后的内容。
  type Transform = (value: RouteContent) => RouteContent

  /**
   * 在编排调整确认后执行后续操作。
   *
   * 没有挂载编排面板时以恒等转换继续，让回调签名保持一致。
   *
   * @param next 接收最终编排转换的后续操作。
   */
  function guardArrangement(next: (transform: Transform) => void) {
    // 有未应用的编排时先弹确认，用户取消则不会继续执行 next。
    if (arrangement.current) arrangement.current.guard(next)
    else next((value) => value)
  }

  /**
   * 判断应用指定编排后是否仍有未保存改动。
   *
   * 先合并待应用的编排再比较，避免把「只差一次应用」误判为已保存。
   *
   * @param transform 待合入草稿的编排转换。
   * @returns 草稿有改动时为真；尚未进入编辑时为 null。
   */
  function hasRouteChanges(transform: Transform) {
    return editor && JSON.stringify(editor.initial) !== JSON.stringify(transform(editor.content))
  }

  /**
   * 在处理待应用编排后打开新建路线表单。
   *
   * 清除上一次的提交错误；已有草稿保留到用户确认创建为止。
   */
  function openCreate() {
    if (submitLock.current) return
    guardArrangement(() => {
      setCreateError(undefined)
      setCreateOpen(true)
    })
  }

  /**
   * 以服务端草稿开启编辑。
   *
   * 记录 updated_at 作为保存时的并发校验依据；缺少草稿或更新时间的路线直接忽略，
   * 保证进入编辑后总能提交有效的 expected_updated_at。
   *
   * @param record 已加载完整内容且允许编辑的路线。
   */
  function switchEditor(record?: RouteRecord) {
    if (submitLock.current || !record || !canEdit) return
    if (!record.draft || !record.updated_at) return
    const initial = record.draft
    setRouteId(record.route_id)
    setEditor({ id: record.route_id, initial, content: initial, expectedUpdatedAt: record.updated_at })
    setCheck(null)
    setNotice(null)
  }

  /**
   * 退出共享路线草稿编辑。
   *
   * 先处理待应用编排，草稿仍有改动时要求确认放弃。
   */
  function exitEditor() {
    if (submitLock.current) return
    guardArrangement((transform) => {
      if (hasRouteChanges(transform) && !window.confirm('当前路线有未保存的修改。放弃修改并退出编辑？')) return
      setEditor(null)
      setCheck(null)
      setNotice(null)
    })
  }

  /**
   * 基于当前编辑内容应用一次不可变更新。
   *
   * 提交锁持有期间忽略编辑事件，避免写入途中的修改被随后返回的基线覆盖。
   *
   * @param transform 从当前草稿计算下一份内容的函数。
   */
  function edit(transform: (content: RouteContent) => RouteContent) {
    if (submitLock.current) return
    setEditor((current) => current && { ...current, content: transform(current.content) })
  }
  /**
   * 按打开确认框时记下的草稿更新时间与名单版本发布路线。
   *
   * 成功时用服务端回应的名单与发布时间更新状态；失败时清除该路线的名单缓存，
   * 促使界面重新读取后再试。两种结果都会关闭确认框并释放提交锁。
   *
   * @returns 发布请求与界面状态收尾完成后的 Promise。
   */
  async function confirmSharedPublish() {
    // 确认框的目标必须仍是当前展示路线，且没有出现新的阻断原因。
    if (!sharedRelease || sharedRelease.id !== displayedId || publishBlock || submitLock.current) return
    const { id, stamp, revision } = sharedRelease
    submitLock.current = true
    setOperation('publish')
    setNotice(null)
    try {
      const value = await sharedRoutePublication.publish(id, stamp, revision)
    // 缺少发布时间的响应视为异常，不覆盖已有的名单状态。
      if (!value.published_at) throw new Error('未读取到发布状态。')
      setRecipientResult({ id, value })
      setNotice({ type: 'success', text: '学习路线已发布。' })
    } catch (error) {
    // 只清除本次目标的名单缓存，其他路线已读取的结果保持不变。
      setRecipientResult((result) => result?.id === id ? undefined : result)
      setNotice({ type: 'error', text: error instanceof Error ? error.message : '发布失败，请核对当前草稿后重试。' })
    } finally {
      setSharedRelease(undefined)
      setOperation(null)
      submitLock.current = false
    }
  }

  /**
   * 保存共享路线草稿及已应用的课程编排。
   *
   * 提交编辑基线的 updated_at 以及编辑开始时已持久化的阶段标识，供服务端区分新增与删除；
   * 名称为空时只标记校验状态，不发起请求。
   */
  function saveDraft() {
    if (!editor || !sharedDraftActions || !activeDetailReady || submitLock.current) return
    guardArrangement((transform) => {
      // 应用和保存可能处于同一轮 React 更新，直接使用转换后的路线内容。
      const content = transform(editor.content)
      setCheck('draft')
      setNotice(null)
      if (!content.name.trim()) return
      // 只有编辑开始时已存在的阶段算已持久化，新阶段交给服务端创建。
      const persistedStageIds = new Set(editor.initial.stages.map(({ stage_id }) => stage_id))
      void writeShared('draft', () => sharedDraftActions.save(editor.id, content, editor.expectedUpdatedAt, persistedStageIds))
    })
  }

  /**
   * 执行创建或保存，并以服务端返回的规范草稿更新编辑基线。
   *
   * 写入期间互斥；失败时保留草稿与表单输入，创建失败写进弹窗，保存失败写进页面提示。
   *
   * @param mode 写入类型，决定反馈位置以及创建成功后是否切换路线。
   * @param write 返回服务端规范记录的写入操作。
   * @returns 写入与状态收尾完成后的 Promise。
   */
  async function writeShared(mode: 'create' | 'draft', write: () => Promise<RouteRecord>) {
    if (submitLock.current) return
    submitLock.current = true
    setOperation(mode)
    setCreateError(undefined)
    setNotice(null)
    try {
      const record = await write()
      // 响应缺少可编辑草稿时按失败处理，避免把过期内容当成新基线。
      if (!record.draft || !record.updated_at || record.databaseStatus !== 'draft') {
        throw new Error('未返回可编辑的路线草稿，请重新打开工作区确认保存结果。')
      }
      setRouteId(record.route_id)
      // 创建成功时通知外层选中新路线，保持标签页与当前路线一致。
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

  return <section className="learning-routes learning-routes--fixed" aria-label="路线管理">
    <LearningPageHeader title="学习路线" actions={headerActions} className="lr-header" actionsClassName="lr-header-actions" />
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
        {displayedId && <Button disabled={busy} onClick={() => setRosterRouteId(displayedId)}>适用学员{recipientState?.value ? ' · ' + recipientState.value.students.length + '人' : ''}</Button>}
        {recipientState?.value && <span className="lr-draft-state" aria-live="polite">{savedChanges ? '已发布 · 草稿待发布' : live ? '已发布' : '未发布'}</span>}
        {/* 按菜单键选择草稿或已发布版本，打开对应内容的只读预览。 */}
        <Dropdown trigger={['click']} menu={{ items: [
          ...(published ? [{ key: 'published', label: '已发布预览' }] : []),
          { key: 'draft', label: '草稿预览', disabled: !draft },
        ], onClick: ({ key }) => {
          const data = key === 'published' ? published : draft
          if (data) setPreview({ title: key === 'published' ? '已发布预览' : '草稿预览', content: data })
        } }}><Button disabled={busy || !activeDetailReady}>预览 <DownOutlined /></Button></Dropdown>
        {editor ? <>
          <span className="lr-draft-state" aria-live="polite">{dirty ? '草稿有未保存修改' : '编辑草稿'}</span>
          <Button disabled={busy} onClick={exitEditor}>退出</Button>
          <Button type="primary" loading={operation === 'draft'} disabled={busy || !activeDetailReady} onClick={saveDraft}>保存草稿</Button>
        </> : <Button type="primary" disabled={!canEdit || busy} onClick={() => switchEditor(activeRoute)}>编辑路线</Button>}
        {canPublish && <Button autoInsertSpace={false} type={editor ? 'default' : 'primary'} loading={operation === 'publish'}
          disabled={busy || Boolean(publishBlock)} title={publishBlock} onClick={() => {
            if (displayedId && publishStamp && recipientState?.value && !publishBlock && !submitLock.current) {
              setSharedRelease({ id: displayedId, stamp: publishStamp, revision: recipientState.value.revision, count: recipientState.value.students.length })
            }
          }}>{live ? '重新发布' : '发布'}</Button>}
        <Dropdown trigger={['click']} menu={{ items: [
          { key: 'info', label: '路线信息' },
        ], onClick: ({ key }) => {
          if (key === 'info') setInfoOpen(true)
        } }}><Button disabled={busy || !activeDetailReady}>更多 <EllipsisOutlined /></Button></Dropdown>
      </div>}
    </div>
    {notice && <Alert showIcon type={notice.type} title={notice.text} />}
    {recipientState?.error && <Alert showIcon type="warning" title={recipientState.error}
      action={<Button size="small" onClick={() => {
        setRecipientResult(undefined)
        setRecipientReload((value) => value + 1)
      }}>重新读取</Button>} />}
    {nameMissing && <Alert type="error" showIcon title="无法保存草稿" description="请填写路线名称。" />}
    {detailError ? <Alert showIcon type="error" title={detailError}
      action={retryDetail && <Button size="small" onClick={retryDetail}>重试</Button>} />
      : detailPending ? <div className="lr-empty" role="status"><Spin /> 正在加载路线详情…</div>
      : displayed ? <RouteArrangement ref={arrangement} onPendingChange={setArrangementPending} key={displayedId} content={displayed} courses={snapshot.courses} edit={editor ? edit : undefined}
        readOnly={!canEdit && !editor} shared disabled={busy} loadCourse={loadCourse}
        onCreateCourse={canEdit && displayedId && onCreateCourse ? (stageId) => onCreateCourse({ routeId: displayedId, stageId }) : undefined}
        enableEdit={canEdit && !editor && activeRoute ? () => switchEditor(activeRoute) : undefined}
        onEditSharedChapter={displayedId && onEditSharedChapter ? (target) => onEditSharedChapter({ ...target, routeId: displayedId }) : undefined} />
      : <div className="lr-empty"><Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无学习路线">
        <Button type="primary" disabled={!canCreate || busy} onClick={openCreate}>新建路线</Button>
      </Empty></div>}
    {rosterRouteId && rosterRouteId === displayedId && <SharedRouteRecipientsDialog key={rosterRouteId}
      routeId={rosterRouteId} routeName={displayed?.name ?? ''} onClose={() => setRosterRouteId(undefined)}
      onRead={(value, message) => {
        setRecipientResult({ id: rosterRouteId, value })
        if (message) setNotice({ type: 'success', text: message })
      }} />}
    {sharedRelease && sharedRelease.id === displayedId && <SharedPublishDialog live={live} busy={busy}
      blocked={Boolean(publishBlock)} name={displayed?.name} count={sharedRelease.count}
      close={() => setSharedRelease(undefined)} confirm={() => void confirmSharedPublish()} />}
    {sharedDraftActions && createOpen && <CreateRouteDialog routes={snapshot.routes} busy={busy} fixedPeriod={sharedCoursePeriod} loadSource={loadRoute} serverError={createError} close={() => setCreateOpen(false)} create={(next) => {
      if (dirty && !window.confirm('当前路线有未保存的修改。放弃修改并创建新路线？')) return
      void writeShared('create', () => sharedDraftActions.create(next))
    }} />}
    <Modal open={infoOpen} title="路线信息" onCancel={() => setInfoOpen(false)} footer={<Button onClick={() => setInfoOpen(false)}>完成</Button>} destroyOnHidden>
      {content ?
        <div className="lr-fields">
          <label>路线名称 <span className="lr-required">*</span><Input required disabled={busy} status={nameMissing ? 'error' : undefined} maxLength={200} value={content.name} placeholder="例如：初阶学习路线" onChange={(event) => edit((value) => ({ ...value, name: event.target.value }))} /></label>
          <label>适用期次<Input disabled value={content.period} /></label>
          <label className="lr-full-width">路线说明<Input.TextArea maxLength={2000} disabled={busy} value={content.description} autoSize={{ minRows: 2, maxRows: 5 }} onChange={(event) => edit((value) => ({ ...value, description: event.target.value }))} /></label>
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
        <RouteArrangement key={preview.title} content={preview.content} courses={snapshot.courses} shared readOnly loadCourse={loadCourse} />
      </div>}
    </Modal>
  </section>
}
