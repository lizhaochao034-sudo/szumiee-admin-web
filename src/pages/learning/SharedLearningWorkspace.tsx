import { Alert, Button, Modal, Spin } from 'antd'
import { useCallback, useEffect, useState } from 'react'
import { useBeforeUnload, useBlocker, useSearchParams } from 'react-router'
import CourseLibrary from '../../features/course-library/CourseLibrary'
import SharedCourseCreateForm from '../../features/course-library/SharedCourseCreateForm'
import { loadSharedCourse, loadSharedLearningSnapshot, sharedRouteDraft, sharedSnapshotRepository as repo } from '../../features/learning-data/sharedLearningSnapshot'
import { sharedLearningRepository, type LearningCapabilities } from '../../features/learning-data/sharedCourseRepository'
import type { LearningSnapshot, RouteContent, RouteRecord } from '../../features/learning-data/types'
import RouteManagement from '../../features/learning-routes/RouteManagement'
import styles from './LearningWorkspace.module.css'

export const sharedLearningPath = '/learning/shared'

/** 管理共享库中的学习路线和课程，按会话能力开放写入。 */
export default function SharedLearningWorkspace() {
  const [params, setParams] = useSearchParams()
  const courses = params.get('view') === 'courses'
  const heading = courses ? '课程库' : '学习路线'
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{ revision: number; snapshot?: LearningSnapshot; error?: string }>()
  const [routeDirty, setRouteDirty] = useState(false)
  const blocker = useBlocker(({ currentLocation, nextLocation }) => routeDirty && (
    currentLocation.pathname !== nextLocation.pathname || new URLSearchParams(nextLocation.search).get('view') === 'courses'
  ))
  useBeforeUnload(useCallback((event) => {
    if (routeDirty) event.preventDefault()
  }, [routeDirty]))
  const [creating, setCreating] = useState(false)
  const [capabilities, setCapabilities] = useState<LearningCapabilities>()
  const [createdName, setCreatedName] = useState('')
  const loadError = result?.revision === revision ? result.error : undefined
  const snapshot = result?.snapshot
  const refresh = async () => { setRevision((value) => value + 1) }

  useEffect(() => {
    const controller = new AbortController()
    void loadSharedLearningSnapshot(controller.signal).then((snapshot) => {
      if (!controller.signal.aborted) setResult({ revision, snapshot })
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return
      const message = error instanceof Error && !(error instanceof TypeError) ? error.message : '共享数据加载失败，请重试。'
      setResult((previous) => ({ revision, snapshot: previous?.snapshot, error: message }))
    })
    return () => controller.abort()
  }, [revision])

  useEffect(() => {
    const controller = new AbortController()
    void sharedLearningRepository.capabilities(controller.signal).then((value) => {
      if (!controller.signal.aborted) setCapabilities(value)
    }).catch(() => {
      if (!controller.signal.aborted) setCapabilities(undefined)
    })
    return () => controller.abort()
  }, [revision])

  useEffect(() => {
    document.title = heading + ' · 卓工协会管理后台'
    return () => { document.title = '卓工协会 · 综合管理后台' }
  }, [heading])

  async function reloadCourse(id: string) {
    const course = await loadSharedCourse(id)
    setResult((previous) => {
      if (!previous?.snapshot) return previous
      return { ...previous, snapshot: { ...previous.snapshot,
        courses: previous.snapshot.courses.map((record) => record.course_id === id ? course : record),
      } }
    })
  }

  function updateRoute(route: RouteRecord) {
    setResult((value) => {
      if (!value?.snapshot) return value
      const routes = value.snapshot.routes.slice()
      const index = routes.findIndex(({ route_id }) => route_id === route.route_id)
      if (index === -1) routes.push(route)
      else routes[index] = route
      return { ...value, snapshot: { ...value.snapshot, routes } }
    })
    return route
  }

  const routeActions = capabilities?.can_write_routes === true ? {
    create: async (content: RouteContent) => updateRoute(await sharedRouteDraft.create(content)),
    save: async (id: string, content: RouteContent, expectedUpdatedAt: string) =>
      updateRoute(await sharedRouteDraft.save(id, content, expectedUpdatedAt)),
  } : undefined

  function chooseView(showCourses: boolean) {
    if (courses === showCourses) return
    const route = params.get('route')
    const next = new URLSearchParams()
    if (showCourses) next.set('view', 'courses')
    if (route) next.set('route', route)
    setParams(next)
  }

  function chooseCourse(courseId?: string) {
    const next = new URLSearchParams(params)
    next.set('view', 'courses')
    next.delete('chapter')
    if (courseId) next.set('course', courseId)
    else next.delete('course')
    setParams(next)
  }

  function chooseChapter(chapterId?: string) {
    const next = new URLSearchParams(params)
    if (chapterId) next.set('chapter', chapterId)
    else next.delete('chapter')
    setParams(next)
  }

  function openRouteChapter({ courseId, chapterId, routeId }: { courseId: string; chapterId: string; routeId: string }) {
    setParams({ view: 'courses', course: courseId, chapter: chapterId, route: routeId })
  }

  const canWriteTasks = capabilities?.can_write_tasks === true
  const tabs = <nav className={styles.tabs} aria-label="学习路径视图">
    <Button type={courses ? 'text' : 'primary'} aria-pressed={!courses} onClick={() => chooseView(false)}>路线管理</Button>
    <Button type={courses ? 'primary' : 'text'} aria-pressed={courses} onClick={() => chooseView(true)}>课程库</Button>
  </nav>

  return <section className={styles.workspace}>
    {createdName && courses && <Alert type="success" showIcon closable onClose={() => setCreatedName('')} title={'已创建课程「' + createdName + '」'} />}
    {!snapshot && <header className={styles.heading}><h1>{heading}</h1>{tabs}</header>}
    {loadError && <Alert type="error" title={loadError} action={<Button autoInsertSpace={false} onClick={() => void refresh()}>重试</Button>} />}
    {!snapshot ? (loadError ? null : <Spin />) : courses ? <CourseLibrary readOnly snapshot={snapshot} repo={repo} refresh={refresh} onDirty={ignoreDirty} headerActions={tabs}
        selectedCourseId={params.get('course') ?? undefined} onSelectCourse={chooseCourse}
        selectedChapterId={params.get('chapter') ?? undefined} onSelectChapter={chooseChapter} canWriteSharedTasks={canWriteTasks} reloadSharedCourse={reloadCourse}
        onCreateShared={capabilities?.can_create_course === true ? () => { setCreatedName(''); setCreating(true) } : undefined} /> :
        <RouteManagement readOnly snapshot={snapshot} repo={repo} refresh={refresh} onDirty={setRouteDirty} headerActions={tabs}
          sharedDraftActions={routeActions} onEditSharedChapter={canWriteTasks ? openRouteChapter : undefined} selectedRouteId={params.get('route') ?? undefined} onSelectRoute={(id) => setParams({ route: id })} />}
    <Modal open={blocker.state === 'blocked'} title="离开路线编辑？" okText="放弃并离开" cancelText="继续编辑"
      onOk={() => blocker.proceed?.()} onCancel={() => blocker.reset?.()}>
      当前路线有未保存的修改。
    </Modal>
    {creating && courses && <SharedCourseCreateForm onCancel={() => setCreating(false)} onCreated={(course) => {
      setCreating(false)
      setCreatedName(course.name)
      chooseCourse(course.course_id)
      void refresh()
    }} />}
  </section>
}

function ignoreDirty() {}
