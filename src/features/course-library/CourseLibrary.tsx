/**
 * @fileoverview 在共享课程目录与课程详情之间切换课程库视图。
 *
 * 课程摘要与路线引用由 pages/learning/SharedLearningWorkspace.tsx 读取后传入，课程详情由内部 SelectedCourse
 * 经 learning-data/sharedLearningSnapshot.ts 调用共享课程仓库读取，对应后端 app/learning/courses.py 的课程接口。
 * 本组件只依据 URL 中的课程与章节参数决定渲染目录还是详情，目录的搜索、筛选和分页状态留在本地。
 */

import { ArrowLeftOutlined, PlusOutlined } from '@ant-design/icons'
import { Alert, Button, Spin } from 'antd'
import { useEffect, useState, type ReactNode } from 'react'
import type { SharedCourse } from '../learning-data/sharedCourseRepository'
import { loadSharedCourse } from '../learning-data/sharedLearningSnapshot'
import type { CourseRecord, RouteRecord } from '../learning-data/types'
import SharedCourseCatalog from './SharedCourseCatalog'
import SharedCourseDetails from './SharedCourseDetails'
import styles from './CourseLibrary.module.css'

/**
 * 课程库的外部属性。目录与路线引用可能仍在加载，两者各自携带错误文案和独立的重试回调。
 *
 * 选中项由父组件从 URL 查询参数解析后传入，onSelectCourse 与 onSelectChapter 负责把新选中项写回 URL。
 */
type Props = {
  courses?: SharedCourse[]
  catalogError?: string
  retryCatalog: () => void
  routes?: RouteRecord[]
  referencesError?: string
  retryReferences: () => void
  courseId?: string
  chapterId?: string
  onSelectCourse: (id?: string) => void
  onSelectChapter: (id?: string) => void
  onCreateCourse?: () => void
  canWriteTasks: boolean
  headerActions?: ReactNode
}

/**
 * 按选中的课程渲染课程目录或课程详情。
 *
 * 目录在详情视图下不渲染内容但保持挂载，返回时可沿用此前的搜索词与页码。
 *
 * @param props 目录和路线引用数据、选中项、任务写入权限及导航和重试回调。
 */
export default function CourseLibrary(props: Props) {
  const { courses, catalogError, retryCatalog, routes, referencesError, retryReferences, courseId, onSelectCourse, onCreateCourse, headerActions } = props

  // 详情以课程 ID 作为 key 重新挂载，切换课程时丢弃上一门课的请求与加载状态。
  return <section className={styles.page} aria-label="课程库">
    {courseId ? <SelectedCourse key={courseId} {...props} courseId={courseId} /> :
      <header className={styles.pageHeader}>
        <h1 className={styles.title}>课程库</h1>
        <div className={styles.headerActions}>
          <Button type="primary" icon={<PlusOutlined />} disabled={!onCreateCourse} onClick={onCreateCourse}>新建课程</Button>
          {headerActions}
        </div>
      </header>}
    {/* 查看详情期间保留目录的搜索与分页状态。 */}
    {!courseId && catalogError && <Alert type="error" title={catalogError} action={
      <Button autoInsertSpace={false} onClick={retryCatalog}>重试课程目录</Button>} />}
    {courses ? <SharedCourseCatalog hidden={!!courseId} courses={courses} routes={routes} referencesError={referencesError}
      retryReferences={retryReferences} onSelectCourse={onSelectCourse} /> : !courseId && !catalogError && <Spin />}
  </section>
}

/** 详情视图的属性，复用课程库的导航与权限回调，并要求课程 ID 已确定。 */
type DetailProps = Pick<Props, 'chapterId' | 'onSelectCourse' | 'onSelectChapter' | 'canWriteTasks' | 'headerActions'> & { courseId: string }

/**
 * 按课程 ID 读取共享课程详情，并在切换课程或卸载时取消请求。
 *
 * attempt 自增触发重新读取，结果与发起时的 attempt 绑定，过期的响应不会覆盖新的结果。
 *
 * @param props 课程及章节 ID、任务写入权限和导航回调。
 */
function SelectedCourse({ courseId, chapterId, onSelectCourse, onSelectChapter, canWriteTasks, headerActions }: DetailProps) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ attempt: number; course?: CourseRecord; error?: string }>()
  // 只接受本次 attempt 的结果，重试后旧请求的返回不再参与渲染。
  const current = result?.attempt === attempt ? result : undefined
  const content = current?.course?.databaseContent
  const isChapter = content?.chapters.some((chapter) => chapter.chapter_id === chapterId)

  useEffect(() => {
    const controller = new AbortController()
    // 网络中断会以 TypeError 抛出，其英文文案不适合直接展示，统一换成可重试的提示。
    void loadSharedCourse(courseId, controller.signal).then((course) => {
      if (!controller.signal.aborted) setResult({ attempt, course })
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setResult({ attempt, error: error instanceof Error && !(error instanceof TypeError)
        ? error.message : '课程详情加载失败，请重试。' })
    })
    return () => controller.abort()
  }, [courseId, attempt])

  /**
   * 任务写入成功后回读课程，用服务端版本替换当前详情。
   *
   * 回读结果仍写回当前 attempt，不会触发详情加载 effect；失败时异常交给任务编辑器处理。
   *
   * @param id 要回读的课程 ID。
   * @returns 应用最新记录后完成的 Promise。
   * @throws 回读失败时抛出错误，由 SharedChapterTasks 转为可重试的提示。
   */
  async function reload(id: string) {
    const course = await loadSharedCourse(id)
    setResult({ attempt, course })
  }

  return <>
    <header className={styles.pageHeader}>
      <h1 className={styles.title}>{isChapter ? '章节任务' : '课程详情'}</h1>
      <div className={styles.headerActions}>{headerActions}</div>
    </header>
    <div className={styles.editBar}>
      <span className={styles.note}>共享课程正文 · 只读 · 内容版本未提供</span>
      <Button icon={<ArrowLeftOutlined />} onClick={() => onSelectCourse()}>返回课程库</Button>
    </div>
    <div tabIndex={0} role="region" aria-label="课程详情正文" className={styles.editorRegion}>
      {content ? <SharedCourseDetails courseId={courseId} content={content} chapterId={chapterId}
        onSelectChapter={onSelectChapter} canWriteTasks={canWriteTasks} reload={canWriteTasks ? reload : undefined} /> :
        current?.error ? <Alert type="error" title={current.error} action={<Button autoInsertSpace={false}
          onClick={() => setAttempt((value) => value + 1)}>重试课程详情</Button>} /> : <Spin />}
    </div>
  </>
}
