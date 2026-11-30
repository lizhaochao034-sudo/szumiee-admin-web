import { courseVersionFieldErrors } from '../learning-data/validation'
import type { Chapter, CourseContent, CourseRecord, CourseVersion, RouteRecord } from '../learning-data/types'

/** 取得编号最大的版本，避免依赖数据返回顺序。 */
export function latestVersion(course: CourseRecord): CourseVersion | undefined {
  return course.versions.reduce<CourseVersion | undefined>((latest, version) =>
    !latest || version.version > latest.version ? version : latest, undefined)
}

/** 取得草稿或当前可用版本。 */
export function currentContent(course: CourseRecord) {
  return course.draft ?? latestVersion(course)?.content
}

/** 找出在草稿或发布版本中引用课程的路线，每条路线只计一次。 */
export function referencingRoutes(routes: RouteRecord[], id: string) {
  return routes.filter((route) => [route.draft, route.published].some((content) =>
    content?.stages.some((stage) => stage.courses.some((ref) =>
      ref.course_id === id || ref.prerequisite_id === id,
    )),
  ))
}

/** 按编辑顺序生成连续编号，保留章节和任务的 ID。 */
export function renumber(chapters: Chapter[]): Chapter[] {
  return chapters.map((chapter, index) => ({
    ...chapter,
    no: index + 1,
    tasks: chapter.tasks.map((task, taskIndex) => ({ ...task, no: taskIndex + 1 })),
  }))
}

/** 移动一个条目并返回新数组，边界外的移动不生效。 */
export function moveItem<T>(items: T[], index: number, offset: -1 | 1): T[] {
  const target = index + offset
  if (index < 0 || index >= items.length || target < 0 || target >= items.length) return items
  const next = [...items]
  next.splice(target, 0, ...next.splice(index, 1))
  return next
}

/** 检查资源链接是否可以安全地在浏览器打开。 */
export function safeResourceUrl(value?: string) {
  const text = value?.trim() ?? ''
  if (!/^https?:\/\//i.test(text)) return undefined
  try {
    new URL(text)
    return text
  } catch {
    return undefined
  }
}

/** 复制课程内容及资料引用，为新课程分配独立的章节和任务 ID。 */
export function copyContent(content: CourseContent): CourseContent {
  const suffix = '（副本）'
  const copy = editorContent(content)
  return coursePayload({
    ...copy,
    name: copy.name.trim().slice(0, 200 - suffix.length) + suffix,
    chapters: copy.chapters.map((chapter) => ({
      ...chapter,
      chapter_id: crypto.randomUUID(),
      tasks: chapter.tasks.map((task) => ({ ...task, task_id: crypto.randomUUID() })),
    })),
  })
}

/** 复制来源内容，按编号显示已有章节与任务。 */
export function editorContent(content?: CourseContent): CourseContent {
  if (!content) return { name: '', description: '', chapters: [] }
  return {
    ...content,
    chapters: renumber([...content.chapters].sort((a, b) => a.no - b.no).map((chapter) => ({
      ...chapter,
      tasks: [...chapter.tasks].sort((a, b) => a.no - b.no),
    }))),
  }
}

function nameError(name: string) {
  if (!name.trim()) return '名称不能为空'
  if (name.trim().length > 200) return '名称最多 200 字'
  return ''
}

/** 校验课程字段。保存为可用版本时还需填写等级和期次。 */
export function validateCourseEditor(content: CourseContent, mode: 'draft' | 'version') {
  const errors = new Map<string, { location: string; message: string }>()
  function check(key: string, location: string, message: string) {
    if (message) errors.set(key, { location, message })
  }
  check('name', '课程', nameError(content.name))
  if (mode === 'version') {
    const fields = courseVersionFieldErrors(content)
    check('level', '课程等级', fields.level)
    check('cohort_ids', '适用期次', fields.cohort_ids)
  }
  check('web_url', '网课链接', !content.web_url?.trim() || safeResourceUrl(content.web_url) ? '' : '请输入完整的 HTTP 或 HTTPS 链接')
  check('disk_url', '网盘链接', !content.disk_url?.trim() || safeResourceUrl(content.disk_url) ? '' : '请输入完整的 HTTP 或 HTTPS 链接')
  check('chapters', '章节目录', content.chapters.length > 500 ? '最多 500 章' : '')
  content.chapters.forEach((chapter, index) => {
    const location = '第 ' + (index + 1) + ' 章'
    check(chapter.chapter_id, location, nameError(chapter.name))
    check(chapter.chapter_id + '-tasks', location, chapter.tasks.length > 200 ? '最多 200 项任务' : '')
    chapter.tasks.forEach((task, taskIndex) => {
      const taskLocation = location + ' · 第 ' + (taskIndex + 1) + ' 项任务'
      check(task.task_id, taskLocation, nameError(task.name))
      check(task.task_id + '-minutes', taskLocation,
        Number.isSafeInteger(task.estimated_minutes) && task.estimated_minutes >= 0 ? '' : '预计用时须为非负整数')
    })
  })
  return errors
}

/** 清理名称和链接，并重新生成连续编号供保存。 */
export function coursePayload(content: CourseContent): CourseContent {
  return {
    ...content,
    ...(content.level !== undefined && { level: content.level.trim() }),
    ...(content.cohort_ids !== undefined && { cohort_ids: [...new Set(content.cohort_ids.map((period) => period.trim()).filter(Boolean))] }),
    name: content.name.trim(),
    ...(content.web_url !== undefined && { web_url: content.web_url.trim() }),
    ...(content.disk_url !== undefined && { disk_url: content.disk_url.trim() }),
    chapters: renumber(content.chapters.map((chapter) => ({
      ...chapter,
      name: chapter.name.trim(),
      tasks: chapter.tasks.map((task) => ({ ...task, name: task.name.trim() })),
    }))),
  }
}
