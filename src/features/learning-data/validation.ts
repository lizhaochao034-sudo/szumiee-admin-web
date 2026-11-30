import { STAGE_LEVELS } from './types'
import type { CourseContent, CourseRecord, RouteContent } from './types'

/** 校验课程内容是否符合可引用版本的最低要求。 */
export function validateCourse(content: CourseContent): string[] {
  const errors: string[] = []
  if (!content.name.trim()) errors.push('请填写课程名称。')
  errors.push(...Object.values(courseVersionFieldErrors(content)).filter(Boolean))
  if (content.chapters.some((chapter) => !chapter.name.trim())) errors.push('请填写所有章节的名称。')
  if (content.chapters.some((chapter) => chapter.tasks.some((task) => !task.name.trim() || !Number.isInteger(task.estimated_minutes) || task.estimated_minutes < 0))) errors.push('请填写所有任务的名称，预计用时应为非负整数。')
  return errors
}

/** 校验课程可用版本的等级和适用期次。 */
export function courseVersionFieldErrors(content: CourseContent) {
  return {
    level: content.level?.trim() ? '' : '请选择课程等级。',
    cohort_ids: content.cohort_ids?.some((period) => period.trim()) ? '' : '请填写至少一个适用期次。',
  }
}

/** 校验路线发布，前置课程必须出现在当前课程之前。 */
export function validateRoute(content: RouteContent, courses: CourseRecord[]): string[] {
  const errors = new Set<string>()
  if (!content.name.trim() || !content.period.trim()) errors.add('请填写路线名称和适用期次。')
  if (content.stages.some((stage) => !STAGE_LEVELS.includes(stage.level)) ||
    new Set(content.stages.map((stage) => stage.level)).size !== content.stages.length) errors.add('阶段等级必须有效且不重复。')
  const references = content.stages.flatMap((stage) => stage.courses)
  if (!references.length) errors.add('请至少安排一门课程。')
  const seen = new Set<string>()
  const catalog = new Map(courses.map((course) => [course.course_id, course]))
  for (const ref of references) {
    const version = catalog.get(ref.course_id)?.versions.find((item) => item.version === ref.version)
    if (!version) errors.add('有课程引用的版本不可用。')
    if (seen.has(ref.course_id)) errors.add('同一路线不能重复引用同一门课程。')
    if (ref.prerequisite_id !== null && !seen.has(ref.prerequisite_id)) errors.add('前置课程必须排在当前课程之前。')
    seen.add(ref.course_id)
  }
  return [...errors]
}
