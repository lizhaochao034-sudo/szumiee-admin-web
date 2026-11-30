import type { CourseRef, RouteContent, Stage } from '../learning-data/types'

export type ArrangementFields = { stageId: string; order: string; prerequisiteId: string | null }
export type ArrangementTransform = (content: RouteContent) => RouteContent

function placeCourse(stages: Stage[], courseId: string, fields: ArrangementFields, order: number): Stage[] | null {
  const source = stages.find((stage) => stage.courses.some((ref) => ref.course_id === courseId))
  const selected = source?.courses.find((ref) => ref.course_id === courseId)
  const destination = stages.find((stage) => stage.stage_id === fields.stageId)
  if (!source || !selected || !destination || order > arrangementCount(destination, courseId)) return null

  return stages.map((stage) => {
    if (stage !== source && stage !== destination) return stage
    const courses = stage.courses.filter((ref) => ref.course_id !== courseId)
    if (stage === destination) courses.splice(order - 1, 0, { ...selected, prerequisite_id: fields.prerequisiteId })
    return { ...stage, courses }
  })
}

/** 返回课程进入指定阶段后可选的最大顺序。 */
export function arrangementCount(stage: Stage, courseId: string): number {
  return stage.courses.filter((ref) => ref.course_id !== courseId).length + 1
}

/** 按目标位置计算前置候选，顺序未填妥时暂不提供课程候选。 */
export function prerequisiteOptions(stages: Stage[], courseId: string, fields: ArrangementFields): CourseRef[] {
  const order = parseOrder(fields.order)
  const planned = order === null ? null : placeCourse(stages, courseId, fields, order)
  const refs = planned?.flatMap((stage) => stage.courses) ?? []
  return planned ? refs.slice(0, refs.findIndex((ref) => ref.course_id === courseId)) : []
}

function parseOrder(value: string): number | null {
  const order = Number(value)
  return /^\d+$/.test(value) && Number.isSafeInteger(order) && order > 0 ? order : null
}

function invalidIds(stages: Stage[]): Set<string> {
  const seen = new Set<string>()
  const invalid = new Set<string>()
  for (const ref of stages.flatMap((stage) => stage.courses)) {
    if (ref.prerequisite_id !== null && !seen.has(ref.prerequisite_id)) invalid.add(ref.course_id)
    seen.add(ref.course_id)
  }
  return invalid
}

/** 验证预排的位置及前置关系，三个字段只通过同一次草稿更新生效。 */
export function planArrangement(content: RouteContent, courseId: string, fields: ArrangementFields):
  { transform: ArrangementTransform } | { error: 'stage' | 'order' | 'prerequisite' } | { error: 'dependents'; ids: string[] } {
  const destination = content.stages.find((stage) => stage.stage_id === fields.stageId)
  if (!destination) return { error: 'stage' }
  const order = parseOrder(fields.order)
  if (order === null || order > arrangementCount(destination, courseId)) return { error: 'order' }
  const stages = placeCourse(content.stages, courseId, fields, order)
  if (!stages) return { error: 'stage' }
  const invalid = invalidIds(stages)
  if (invalid.has(courseId)) return { error: 'prerequisite' }

  // 避免这次调整破坏原本有效的关系，同时允许逐条修复已有问题的草稿。
  const previousInvalid = invalidIds(content.stages)
  const dependents = [...invalid].filter((id) => !previousInvalid.has(id))
  if (dependents.length) return { error: 'dependents', ids: dependents }

  return { transform: (value) => value.stages === content.stages
    ? { ...value, stages }
    : applyToLatest(value, courseId, fields) }
}

function applyToLatest(content: RouteContent, courseId: string, fields: ArrangementFields): RouteContent {
  const result = planArrangement(content, courseId, fields)
  return 'transform' in result ? result.transform(content) : content
}
