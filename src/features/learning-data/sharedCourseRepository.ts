export type SharedCourse = { course_id: string; name: string; description: string | null; status: string; updated_at: string; chapter_count: number }
export type SharedRoute = { route_id: string; name: string; description: string | null; period: string; status: string; updated_at: string; course_count: number }
type SharedTask = { task_id: string; revision: string; name: string; no: string; description: string | null; estimated_minutes: number; counts_toward_progress: boolean }
export type SharedCourseDetail = SharedCourse & {
  level?: string | null
  periods?: string[]
  period?: string
  chapters: Array<{ chapter_id: string; name: string; no: string; tasks: SharedTask[] }>
  materials: Array<{ name: string; oss_key: string | null; url: string | null }>
}
export type SharedRouteDetail = SharedRoute & { stages: Array<{ stage_id: string; level: string; courses: Array<{ course_id: string; name: string; pos: number; prerequisite_id?: string | null }> }> }
export type SharedPage<T> = { items: T[]; next_offset: number | null }
export const sharedPageSize = 30
export const sharedCourseLevels = ['初阶', '中阶', '高阶'] as const
export const sharedCoursePeriod = '2026-2027'
export const sharedCourseLimits = { name: 120, description: 2000, chapters: 100 } as const
export type SharedCourseCreate = {
  name: string
  description?: string | null
  level: typeof sharedCourseLevels[number]
  period: typeof sharedCoursePeriod
  chapters: Array<{ name: string }>
}

/** 读取一页共享库摘要，切换视图时由调用方取消旧请求。 */
async function list<T>(resource: 'courses' | 'routes', offset: number, signal: AbortSignal): Promise<SharedPage<T>> {
  const params = new URLSearchParams({ offset: String(offset), limit: String(sharedPageSize) })
  const page = await read<SharedPage<T>>(resource + '?' + params, signal)
  if (!page || !Array.isArray(page.items) || (page.next_offset !== null && (!Number.isSafeInteger(page.next_offset) || page.next_offset <= offset))) {
    throw new Error('共享数据响应格式错误。')
  }
  return page
}

/** 获取管理员会话保护的共享只读数据。 */
async function read<T>(resource: string, signal: AbortSignal): Promise<T> {
  const response = await fetch('/api/auth/learning/' + resource, { credentials: 'same-origin', cache: 'no-store', signal })
  if (response.status === 401) throw new Error('登录已失效，请重新登录。')
  if (response.status === 403) throw new Error('当前账号无权查看共享数据。')
  if (response.status === 404) throw new Error('该记录已不存在，请返回列表。')
  if (!response.ok) throw new Error('共享数据加载失败，请重试。')
  return response.json() as Promise<T>
}

/** 创建共享课程及有序章节，写入结果以服务端返回的课程 ID 为准。 */
async function createCourse(payload: SharedCourseCreate): Promise<SharedCourseDetail> {
  const uncertain = '未能确认课程是否已创建。请先刷新课程库核对，再决定是否重试。'
  const response = await fetch('/api/auth/learning/courses', {
    method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).catch(() => { throw new Error(uncertain) })
  if (response.status === 401) throw new Error('登录已失效，请重新登录。')
  if (response.status === 403) throw new Error('当前账号无权新增共享课程。')
  if (response.status === 409 || response.status === 422) {
    const body = await response.json().catch(() => null) as { detail?: unknown } | null
    if (typeof body?.detail === 'string' && body.detail.trim()) throw new Error(body.detail)
    throw new Error(response.status === 409 ? '课程与现有记录冲突，请核对后重试。' : '请检查课程信息后再提交。')
  }
  if (response.status === 503) throw new Error('共享课程暂时无法保存，请稍后重试。')
  if (response.status !== 201) throw new Error(uncertain)
  const course = await response.json().catch(() => null) as SharedCourseDetail | null
  if (typeof course?.course_id !== 'string' || !course.course_id) throw new Error(uncertain)
  return course
}

type SharedRouteDraft = {
  name: string
  period: string
  description: string
  stages: Array<{ level: string; courses: Array<{ course_id: string; prerequisite_id?: string | null }> }>
}

/** 保存路线草稿，保留服务端校验结果供编辑器显示。 */
async function writeRoute(method: 'POST' | 'PUT', path: string, payload: SharedRouteDraft & { expected_updated_at?: string }): Promise<SharedRouteDetail> {
  const uncertain = '未能确认路线是否已保存，请先核对路线列表。'
  const response = await fetch('/api/auth/learning/' + path, {
    method, credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  }).catch(() => { throw new Error(uncertain) })
  if (response.status === 401) throw new Error('登录已失效，请重新登录。')
  if (response.status === 403) throw new Error('当前账号无权保存路线草稿。')
  if (response.status === 404) throw new Error('该路线已不存在，请核对后重试。')
  if (response.status === 409 || response.status === 422 || response.status === 503) {
    const body = await response.json().catch(() => null) as { detail?: unknown } | null
    if (typeof body?.detail === 'string' && body.detail.trim()) throw new Error(body.detail)
    if (response.status === 409) throw new Error('路线数据有冲突，请重新核对。')
    if (response.status === 422) throw new Error('请检查路线信息后再提交。')
    throw new Error('暂时无法保存路线，请稍后重试。')
  }
  if (response.status !== (method === 'POST' ? 201 : 200)) throw new Error(uncertain)
  const route = await response.json().catch(() => null) as SharedRouteDetail | null
  if (!route?.route_id || !route.updated_at || !Array.isArray(route.stages)) throw new Error(uncertain)
  return route
}

export type SharedTaskInput = { name: string; description: string; estimated_minutes: number; counts_toward_progress: boolean }

/** 写入指定章节中的任务，保留接口返回的业务校验提示。 */
async function writeTask(courseId: string, chapterId: string, operation:
  | { method: 'POST'; payload: SharedTaskInput & { task_id: string } }
  | { method: 'PUT'; taskId: string; payload: SharedTaskInput & { expected_revision: string } }
  | { method: 'DELETE'; taskId: string; payload: { expected_revision: string } }) {
  const path = 'courses/' + encodeURIComponent(courseId) + '/chapters/' + encodeURIComponent(chapterId) + '/tasks'
  const resource = operation.method === 'POST' ? path : path + '/' + encodeURIComponent(operation.taskId)
  const uncertain = '无法确认任务写入结果，请重试或刷新核对。'
  const response = await fetch('/api/auth/learning/' + resource, {
    method: operation.method, credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(operation.payload),
  }).catch(() => { throw new Error(uncertain) })
  if (response.ok) return
  if (response.status === 401) throw new Error('登录已失效，请重新登录。')
  if (response.status === 403) throw new Error('当前账号无权编辑共享课程任务。')
  const messages: Record<number, string> = {
    404: '该课程、章节或任务已不存在，请刷新核对。',
    409: '任务数据有冲突，请刷新后重新核对。',
    422: '请检查任务信息后再提交。',
    503: '共享任务暂时无法保存，请稍后重试。',
  }
  if (!messages[response.status]) throw new Error(uncertain)
  const body = await response.json().catch(() => null) as { detail?: unknown } | null
  throw new Error(typeof body?.detail === 'string' && body.detail.trim() ? body.detail : messages[response.status])
}

export type LearningCapabilities = { can_create_course: boolean; can_write_routes: boolean; can_write_tasks: boolean }

/** 提供共享课程写入及课程、路线查询。 */
export const sharedLearningRepository = {
  capabilities: async (signal: AbortSignal): Promise<LearningCapabilities> => {
    const value = await read<Partial<LearningCapabilities> | null>('capabilities', signal)
    return {
      can_create_course: value?.can_create_course === true,
      can_write_routes: value?.can_write_routes === true,
      can_write_tasks: value?.can_write_tasks === true,
    }
  },
  createCourse,
  writeTask,
  createRoute: (payload: SharedRouteDraft) => writeRoute('POST', 'routes', payload),
  saveRouteDraft: (id: string, payload: SharedRouteDraft, expectedUpdatedAt: string) =>
    writeRoute('PUT', 'routes/' + encodeURIComponent(id) + '/draft', { ...payload, expected_updated_at: expectedUpdatedAt }),
  listCourses: (offset: number, signal: AbortSignal) => list<SharedCourse>('courses', offset, signal),
  listRoutes: (offset: number, signal: AbortSignal) => list<SharedRoute>('routes', offset, signal),
  getCourse: (id: string, signal: AbortSignal) => read<SharedCourseDetail>('courses/' + encodeURIComponent(id), signal),
  getRoute: (id: string, signal: AbortSignal) => read<SharedRouteDetail>('routes/' + encodeURIComponent(id), signal),
}
