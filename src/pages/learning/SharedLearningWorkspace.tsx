/**
 * @fileoverview 共享学习工作区，统一协调路线和课程库的 URL 选中状态、按需读取、写权限与未保存拦截。
 *
 * 数据来自 features/learning-data 的共享仓库和快照适配器，后端入口为
 * app/learning/routes.py（GET /routes、POST /routes、PUT /routes/{id}/draft）、
 * app/learning/courses.py（GET /courses、GET /courses/{id}、POST /courses）
 * 与 app/learning/capability_router.py（GET /capabilities），请求统一挂在 /api/auth/learning 前缀下。
 *
 * 视图由查询参数决定：?view=courses 打开课程库，?course= 与 ?chapter= 定位课程和章节；
 * 其余情况显示路线看板，?route= 选择路线。选中项全部写回 URL，刷新或分享链接都能还原。
 * 所有读取都绑定 AbortController，切换视图或选中项时取消过期响应，避免旧结果覆盖新状态。
 */

import { Alert, Button, Modal, Spin } from 'antd'
import { useCallback, useEffect, useState } from 'react'
import { useBeforeUnload, useBlocker, useSearchParams } from 'react-router'
import CourseLibrary from '../../features/course-library/CourseLibrary'
import SharedCourseCreateForm from '../../features/course-library/SharedCourseCreateForm'
import { loadSharedCourse, loadSharedCourseDirectory, loadSharedRoute, loadSharedRouteDirectory, loadSharedRouteReferences, mapRouteCourseSummary, sharedRouteDraft } from '../../features/learning-data/sharedLearningSnapshot'
import { sharedLearningRepository, type LearningCapabilities, type SharedCourse } from '../../features/learning-data/sharedCourseRepository'
import type { RouteContent, RouteRecord } from '../../features/learning-data/types'
import SharedRouteManagement from '../../features/learning-routes/SharedRouteManagement'
import styles from './LearningWorkspace.module.css'

type QueryResult<T> = { key: string; value?: T; error?: string }

/**
 * 读取当前视图所需的数据，读取键变化后立即隐藏旧结果。
 *
 * 每次读取都新建 AbortController，键变化或组件卸载时中止旧请求；结果带上查询键，
 * 只有键与当前请求匹配才返回，慢请求不会写进新视图。
 *
 * @param key 当前数据的查询键，未启用时传 undefined。
 * @param load 接收查询键与取消信号的读取函数，须是模块级稳定引用，否则每次渲染都会重新请求。
 * @returns 当前结果、重试函数，以及供写入响应直接更新缓存的状态设置函数。
 */
function useLearningQuery<T>(key: string | undefined, load: (key: string, signal: AbortSignal) => Promise<T>) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<QueryResult<T>>()
  useEffect(() => {
    // 未启用的查询直接跳过，切到课程库时不再请求路线目录。
    if (key === undefined) return
    const controller = new AbortController()
    void load(key, controller.signal).then((value) => {
      if (!controller.signal.aborted) setResult({ key, value })
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setResult({ key, error: loadMessage(error) })
    })
    return () => controller.abort()
  }, [key, load, attempt])

  /**
   * 清除本次失败结果并重新请求当前数据。
   *
   * 由错误提示条上的重试按钮触发，递增尝试次数即可让 effect 重新执行同一个 key。
   */
  function retry() {
    setResult(undefined)
    setAttempt((value) => value + 1)
  }

  // 键不匹配时视为无结果，旧数据不会在新视图的加载间隙短暂露出。
  return { result: result?.key === key ? result : undefined, retry, setResult }
}

/**
 * 获取路线列表摘要，目录键只用来控制数据何时刷新。
 *
 * 读取函数每次都重新拉取整份目录，查询键只决定何时刷新，因此参数本身不参与请求。
 *
 * @param _key 目录查询键，仅作为 useLearningQuery 的缓存键。
 * @param signal 取消目录请求的信号。
 * @returns 供列表展示与选中的路线摘要。
 */
function readRoutes(_key: string, signal: AbortSignal) {
  return loadSharedRouteDirectory(signal)
}

/**
 * 获取路线编排可用的课程候选目录。
 *
 * 这里只取摘要并映射为编排记录，章节由右栏按课程单独读取，避免一次拉取全部详情。
 *
 * @param _key 目录查询键，仅用于控制刷新时机。
 * @param signal 取消目录请求的信号。
 * @returns 课程摘要及其可用状态。
 */
async function readRouteCourses(_key: string, signal: AbortSignal) {
  return (await loadSharedCourseDirectory(signal)).map(mapRouteCourseSummary)
}

/**
 * 把读取失败转换为可直接展示的文案。
 *
 * 仓库层已把 401、403、404 等状态翻译成中文 Error；网络中断则由 fetch 抛出 TypeError，
 * 其 message 不利于阅读，统一换成可重试的提示。
 *
 * @param error 请求被拒绝的原因。
 * @returns 可放在提示条中的错误文本。
 */
function loadMessage(error: unknown) {
  return error instanceof Error && !(error instanceof TypeError) ? error.message : '共享数据加载失败，请重试。'
}

/**
 * 组织共享路线和课程库两个视图，用 URL 保留选中项，并按会话能力开放写操作。
 *
 * 挂载后并行确认 capabilities、读取路线目录与编排课程目录，再按选中项加载路线详情；
 * 课程库只在 ?view=courses 时读取课程目录，路线引用统计再延后到目录可用之后。
 * 任一步失败都停留在当前视图并给出对应重试入口，已显示的课程目录在重读失败时仍会保留。
 */
export default function SharedLearningWorkspace() {
  const [params, setParams] = useSearchParams()
  // 只有显式 view=courses 才进入课程库，其余参数组合一律回到路线看板。
  const courses = params.get('view') === 'courses'
  const courseId = params.get('course') ?? undefined
  const heading = courses ? '课程库' : '学习路线'
  const [revision, setRevision] = useState(0)
  const [catalogAttempt, setCatalogAttempt] = useState(0)
  const [catalog, setCatalog] = useState<{ items?: SharedCourse[]; error?: string }>()
  const [referencesAttempt, setReferencesAttempt] = useState(0)
  const [references, setReferences] = useState<{ routes?: RouteRecord[]; error?: string }>()
  // 未保存的路线会阻止离开工作区或切换到课程库。
  const [routeDirty, setRouteDirty] = useState(false)
  // 仅更换 ?route= 选中项不算离开，因此只在路径变化或下一地址带 view=courses 时拦截。
  const blocker = useBlocker(({ currentLocation, nextLocation }) => routeDirty && (
    currentLocation.pathname !== nextLocation.pathname || new URLSearchParams(nextLocation.search).get('view') === 'courses'
  ))
  // 刷新或关闭标签页无法由路由拦截，只能交给浏览器的原生离开确认。
  useBeforeUnload(useCallback((event) => {
    if (routeDirty) event.preventDefault()
  }, [routeDirty]))
  const [creating, setCreating] = useState(false)
  const [capabilities, setCapabilities] = useState<LearningCapabilities>()
  const [createdName, setCreatedName] = useState('')
  // 路线目录和编排候选仅在路线视图加载。创建课程后递增版本触发刷新。
  const routeKey = courses ? undefined : String(revision)
  const directory = useLearningQuery(routeKey, readRoutes)
  const courseDirectory = useLearningQuery(routeKey, readRouteCourses)
  const routes = directory.result?.value
  const requestedRouteId = params.get('route')
  // URL 中的路线可能已被删除或从未存在，此时回退到目录第一条，避免看板出现空白。
  const selectedRouteId = routes?.find(({ route_id }) => route_id === requestedRouteId)?.route_id ?? routes?.[0]?.route_id
  const detail = useLearningQuery(courses ? undefined : selectedRouteId, loadSharedRoute)
  const selectedDetail = detail.result?.value
  // 只把选中路线的完整详情合入快照，其余路线仍是摘要，看板因此只需读取一条详情。
  const snapshot = routes && {
    routes: routes.map((route) => route.route_id === selectedDetail?.route_id ? selectedDetail : route),
    courses: courseDirectory.result?.value ?? [],
  }

  // 能力读取失败按只读处理：写入口保持隐藏，读取功能不受影响；创建课程后随 revision 重新读取。
  useEffect(() => {
    const controller = new AbortController()
    void sharedLearningRepository.capabilities(controller.signal).then((value) => {
      if (!controller.signal.aborted) setCapabilities(value)
    }).catch(() => {
      if (!controller.signal.aborted) setCapabilities(undefined)
    })
    return () => controller.abort()
  }, [revision])

  // 目录保留旧数据和本地筛选，返回列表时发起新读取。
  const catalogVisible = courses && !courseId
  const hasCatalog = !!catalog?.items

  // 每次重新进入目录都整份重取；失败时保留上一批 items，只叠加错误提示，避免列表闪空。
  useEffect(() => {
    if (!catalogVisible) return
    const controller = new AbortController()
    void loadSharedCourseDirectory(controller.signal).then((items) => {
      if (!controller.signal.aborted) setCatalog({ items })
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setCatalog((previous) => ({ items: previous?.items, error: loadMessage(error) }))
    })
    return () => controller.abort()
  }, [catalogVisible, catalogAttempt])

  useEffect(() => {
    // 延迟读取路线引用，使课程目录能独立展示并处理错误。
    if (!catalogVisible || !hasCatalog) return
    const controller = new AbortController()
    void loadSharedRouteReferences(controller.signal).then((routes) => {
      if (!controller.signal.aborted) setReferences({ routes })
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setReferences({ error: loadMessage(error) })
    })
    return () => controller.abort()
  }, [catalogVisible, hasCatalog, referencesAttempt])

  // 标题跟随视图切换；卸载时恢复站点默认标题，避免离开后仍显示“课程库”。
  useEffect(() => {
    document.title = heading + ' · 卓工协会管理后台'
    return () => { document.title = '卓工协会 · 综合管理后台' }
  }, [heading])

  /**
   * 用写入响应就地更新目录和当前详情，保留服务端分配的阶段 ID 与校验时间。
   *
   * 不重新拉取目录，避免刚保存的路线在列表中短暂消失；新建的路线追加到末尾，
   * 详情只在命中所选路线时覆盖。
   *
   * @param route 写入成功后返回的完整路线。
   * @returns 原样返回该路线，供编辑器更新下一次写入的基准。
   */
  function updateRoute(route: RouteRecord) {
    if (routeKey !== undefined) directory.setResult((entry) => {
      if (entry?.key !== routeKey || !entry.value) return entry
      const exists = entry.value.some(({ route_id }) => route_id === route.route_id)
      const value = exists ? entry.value.map((item) => item.route_id === route.route_id ? route : item) : [...entry.value, route]
      return { key: routeKey, value }
    })
    if (route.route_id === selectedRouteId) detail.setResult({ key: route.route_id, value: route })
    return route
  }

  /**
   * 创建路线草稿，并把服务端返回的记录并入当前列表。
   *
   * @param content 新路线的名称、期次和初始阶段。
   * @returns 持久化后的路线详情，含服务端分配的 ID 与更新时间。
   * @throws 服务拒绝创建或响应不完整时保留接口错误，由调用方在弹窗内展示。
   */
  async function createRoute(content: RouteContent) {
    return updateRoute(await sharedRouteDraft.create(content))
  }

  /**
   * 保存路线草稿，并同步下一次写入所需的更新时间。
   *
   * 新建阶段由服务端分配 ID，因此要把编辑前已有的阶段 ID 一并传回，避免把旧阶段当成新增。
   *
   * @param id 要保存的路线 ID。
   * @param content 管理员编辑后的草稿。
   * @param expectedUpdatedAt 编辑前记录的服务端更新时间，用于并发写入校验。
   * @param persistedStageIds 编辑前已持久化的阶段 ID，用于区分新增阶段。
   * @returns 保存后的路线详情，含新的更新时间。
   * @throws 版本冲突或保存失败时保留接口错误，编辑器据此保留未提交的修改。
   */
  async function saveRoute(id: string, content: RouteContent, expectedUpdatedAt: string, persistedStageIds: ReadonlySet<string>) {
    return updateRoute(await sharedRouteDraft.save(id, content, expectedUpdatedAt, persistedStageIds))
  }

  // 只有服务端明确返回 true 才注入写入入口；能力缺失或读取失败时保持只读。
  const routeActions = capabilities?.can_write_routes === true ? { create: createRoute, save: saveRoute } : undefined

  /**
   * 在路线和课程库之间切换，并保留路线选择。
   *
   * 这里重建查询串而不是逐个删除参数，离开视图时课程与章节定位会自然失效。
   *
   * @param showCourses 是否打开课程库。
   */
  function chooseView(showCourses: boolean) {
    if (courses === showCourses) return
    const route = params.get('route')
    const next = new URLSearchParams()
    if (showCourses) next.set('view', 'courses')
    if (route) next.set('route', route)
    setParams(next)
  }

  /**
   * 切换课程详情，并清除上一门课的章节参数。
   *
   * 保留 ?route=，从课程返回路线看板时仍停留在原来的路线。
   *
   * @param courseId 要打开的课程 ID，省略时返回课程目录。
   */
  function chooseCourse(courseId?: string) {
    const next = new URLSearchParams(params)
    next.set('view', 'courses')
    next.delete('chapter')
    if (courseId) next.set('course', courseId)
    else next.delete('course')
    setParams(next)
  }

  /**
   * 更新课程详情中的选中章节。
   *
   * 章节只影响详情内的任务定位，不改变课程目录的筛选条件。
   *
   * @param chapterId 章节 ID，省略时清除选择。
   */
  function chooseChapter(chapterId?: string) {
    const next = new URLSearchParams(params)
    if (chapterId) next.set('chapter', chapterId)
    else next.delete('chapter')
    setParams(next)
  }

  /**
   * 从路线右栏直达课程章节，并保留返回路线时的选中项。
   *
   * 四个参数一次写入，顺序无关；刷新或分享后的地址能复现同一章节。
   *
   * @param target 路线、课程与章节的定位信息。
   */
  function openRouteChapter({ courseId, chapterId, routeId }: { courseId: string; chapterId: string; routeId: string }) {
    setParams({ view: 'courses', course: courseId, chapter: chapterId, route: routeId })
  }

  // 任务写入能力独立于路线权限，未明确返回 true 时不开放章节编辑。
  const canWriteTasks = capabilities?.can_write_tasks === true
  /** 两个视图共用同一组切换按钮，课程库把它渲染在自己的页眉右侧。 */
  const tabs = <nav className={styles.tabs} aria-label="学习路径视图">
    <Button type={courses ? 'text' : 'primary'} aria-pressed={!courses} onClick={() => chooseView(false)}>路线管理</Button>
    <Button type={courses ? 'primary' : 'text'} aria-pressed={courses} onClick={() => chooseView(true)}>课程库</Button>
  </nav>

  // 课程库与路线看板互斥渲染；进入课程库后路线目录停止读取，返回时由 effect 重新发起。
  return <section className={styles.workspace}>
    {createdName && courses && <Alert type="success" showIcon closable onClose={() => setCreatedName('')} title={'已创建课程「' + createdName + '」'} />}
    {courses ? <CourseLibrary courses={catalog?.items} catalogError={catalog?.error} retryCatalog={() => {
        setCatalog(undefined)
        setCatalogAttempt((value) => value + 1)
      }} routes={references?.routes} referencesError={references?.error} retryReferences={() => {
        setReferences(undefined)
        setReferencesAttempt((value) => value + 1)
      }} headerActions={tabs} courseId={courseId} onSelectCourse={chooseCourse} chapterId={params.get('chapter') ?? undefined}
        onSelectChapter={chooseChapter} canWriteTasks={canWriteTasks}
        onCreateCourse={capabilities?.can_create_course === true ? () => { setCreatedName(''); setCreating(true) } : undefined} /> : <>
      {!snapshot && <header className={styles.heading}><h1>{heading}</h1>{tabs}</header>}
      {directory.result?.error && <Alert type="error" title={directory.result.error} action={<Button autoInsertSpace={false} onClick={directory.retry}>重试路线目录</Button>} />}
      {courseDirectory.result?.error && <Alert type="warning" title="编排课程目录加载失败" description={courseDirectory.result.error} action={<Button autoInsertSpace={false} onClick={courseDirectory.retry}>重试课程目录</Button>} />}
      {snapshot ? <SharedRouteManagement snapshot={snapshot} onDirty={setRouteDirty} headerActions={tabs}
        sharedDraftActions={routeActions} onEditSharedChapter={canWriteTasks ? openRouteChapter : undefined}
        selectedRouteId={selectedRouteId} onSelectRoute={(id) => setParams({ route: id })}
        detailPending={Boolean(selectedRouteId && !detail.result)} detailError={detail.result?.error}
        retryDetail={detail.retry} loadRoute={loadSharedRoute} loadCourse={loadSharedCourse} /> : !directory.result?.error && <Spin />}
    </>}
    <Modal open={blocker.state === 'blocked'} title="离开路线编辑？" okText="放弃并离开" cancelText="继续编辑"
      onOk={() => blocker.proceed?.()} onCancel={() => blocker.reset?.()}>
      当前路线有未保存的修改。
    </Modal>
    {creating && courses && <SharedCourseCreateForm onCancel={() => setCreating(false)} onCreated={(course) => {
      setCreating(false)
      setCreatedName(course.name)
      chooseCourse(course.course_id)
      // 下次进入路线视图时读取新课程，目录回到列表后也会重新获取。
      setRevision((value) => value + 1)
    }} />}
  </section>
}
