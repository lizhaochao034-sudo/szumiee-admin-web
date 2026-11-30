import { sharedLearningRepository as source, type SharedCourseDetail, type SharedPage, type SharedRouteDetail } from './sharedCourseRepository'
import { STAGE_LEVELS, type CourseRecord, type LearningRepository, type LearningSnapshot, type RouteContent, type RouteRecord } from './types'

/** 读取完整目录，让课程搜索和路线引用数覆盖所有服务端分页。 */
async function readDirectory<T>(load: (offset: number, signal: AbortSignal) => Promise<SharedPage<T>>, signal: AbortSignal) {
  const items: T[] = []
  let offset: number | null = 0
  while (offset !== null) {
    const page: SharedPage<T> = await load(offset, signal)
    items.push(...page.items)
    offset = page.next_offset
  }
  return items
}

function mapCourse(course: SharedCourseDetail): CourseRecord {
  return {
    course_id: course.course_id, draft: null, versions: [],
    status: course.status === 'disabled' ? 'disabled' : undefined,
    databaseStatus: course.status,
    databaseContent: {
      name: course.name, description: course.description ?? '', level: course.level ?? undefined, cohort_ids: course.periods,
      materials: course.materials.map(({ name, url }) => ({ name, url })),
      chapters: course.chapters.map((chapter, index) => ({
        chapter_id: chapter.chapter_id, name: chapter.name, no: index + 1, displayNo: chapter.no,
        tasks: chapter.tasks.map((task, taskIndex) => ({ ...task, no: taskIndex + 1, displayNo: task.no, description: task.description ?? '' })),
      })),
    },
  }
}

/** 回读指定课程，将持久化任务同步到两个共享视图。 */
export async function loadSharedCourse(courseId: string): Promise<CourseRecord> {
  return mapCourse(await source.getCourse(courseId, new AbortController().signal))
}

/** 使用数据库的路线状态和更新时间构建看板记录。 */
function mapRoute(route: SharedRouteDetail): RouteRecord {
  const content = {
    name: route.name, period: route.period, description: route.description ?? '',
    stages: route.stages.map((stage) => {
      const level = STAGE_LEVELS.find((value) => value === stage.level)
      if (!level) throw new Error('共享数据包含未知的路线阶段。')
      return {
        stage_id: stage.stage_id, level,
        // 共享排课只返回课程 ID。内部使用 0 区分当前内容和演示固定版本。
        courses: stage.courses.map(({ course_id, prerequisite_id }) => ({ course_id, version: 0, prerequisite_id: prerequisite_id ?? null })),
      }
    }),
  }
  const published = route.status === 'active' || route.status === 'published'
  return { route_id: route.route_id, draft: published ? null : content, published: published ? content : null,
    updated_at: route.updated_at, databaseStatus: route.status }
}

/** 将共享 API 数据转换为演示组件使用的工作区模型。 */
export async function loadSharedLearningSnapshot(signal: AbortSignal): Promise<LearningSnapshot> {
  const routes = await readDirectory(source.listRoutes, signal)
  const courses = await readDirectory(source.listCourses, signal)
  const snapshot: LearningSnapshot = { routes: [], courses: [] }
  // 逐条读取，避免小规模开发库的连接隧道瞬间承受大量并发请求。
  for (const { route_id } of routes) snapshot.routes.push(mapRoute(await source.getRoute(route_id, signal)))
  for (const { course_id } of courses) snapshot.courses.push(mapCourse(await source.getCourse(course_id, signal)))
  return snapshot
}

/** 数组顺序为草稿中的阶段与课程顺序，后端统一落库。 */
function routePayload(content: RouteContent) {
  return {
    name: content.name,
    period: content.period,
    description: content.description,
    stages: content.stages.map(({ level, courses }) => ({
      level,
      courses: courses.map(({ course_id, prerequisite_id }) => ({ course_id, prerequisite_id })),
    })),
  }
}

/** 共享路线草稿写入，返回持久化的路线和并发校验时间。 */
export const sharedRouteDraft = {
  create: async (content: RouteContent) => mapRoute(await source.createRoute(routePayload(content))),
  save: async (id: string, content: RouteContent, expectedUpdatedAt: string) =>
    mapRoute(await source.saveRouteDraft(id, routePayload(content), expectedUpdatedAt)),
}

async function unavailable(): Promise<never> {
  throw new Error('共享库暂未提供此操作。')
}

/** 为工作区组件提供共享数据读取，其他操作由对应接口单独接入。 */
export const sharedSnapshotRepository: LearningRepository = {
  load: () => loadSharedLearningSnapshot(new AbortController().signal),
  saveCourse: unavailable, listResourceOptions: unavailable, loadAudienceOptions: unavailable,
  previewAudience: unavailable, setCourseDisabled: unavailable, deleteCourse: unavailable,
  saveRoute: unavailable, deleteRoute: unavailable,
}
