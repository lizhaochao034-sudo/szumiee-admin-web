import { STAGE_LEVELS, type Stage, type StageLevel } from './types'
import { audienceOptions, matchAudience, normalizeDemoAudience } from './audienceDemo'
import { resourceOptions } from './resourceDemo'
import { createLearningDemo } from './demo'
import type { LearningRepository, LearningSnapshot, RouteContent } from './types'
import { validateCourse, validateRoute } from './validation'

function requireValid(errors: string[]) {
  if (errors.length) throw new Error(errors.join(' '))
}

function containsCourse(content: RouteContent | null, id: string): boolean {
  return content?.stages.some((stage) => stage.courses.some((course) => (course.course_id === id || course.prerequisite_id === id))) ?? false
}

/** 按管理员隔离浏览器中的演示数据。读取损坏数据时保留原值并报告错误。 */
export function createLocalLearningRepository(adminId: string): LearningRepository {
  const key = 'szumiee.learning.demo.v1:' + adminId

  function read(): LearningSnapshot {
    const raw = localStorage.getItem(key)
    if (raw === null) return createLearningDemo()
    try {
      const data = JSON.parse(raw) as LearningSnapshot | null
      if (!Array.isArray(data?.courses) || !Array.isArray(data?.routes)) throw new Error('invalid')
      // 旧学校选项合并进现有样例学校，保留已保存路线的适用范围选择。
      for (const route of data.routes) {
        for (const content of [route.draft, route.published]) {
          if (!content) continue
          const { level: legacyLevel } = content as RouteContent & { level?: string }
          const stages: Stage[] = []
          for (const oldStage of content.stages) {
            const label = oldStage.level ?? (oldStage as Stage & { name?: string }).name
            const preferred = STAGE_LEVELS.find((level) => level === label)
              ?? (stages.length === 0 ? STAGE_LEVELS.find((level) => level === legacyLevel) : undefined)
            const available = STAGE_LEVELS.filter((level) => !stages.some((stage) => stage.level === level))
            const level: StageLevel | undefined = preferred && available.includes(preferred) ? preferred : available[0]
            if (level) stages.push({ stage_id: oldStage.stage_id, level, courses: oldStage.courses })
            else throw new Error('legacy stage count exceeds supported levels')
          }
          content.stages = stages.sort((a, b) => STAGE_LEVELS.indexOf(a.level) - STAGE_LEVELS.indexOf(b.level))
          delete (content as RouteContent & { level?: string }).level
          if (content.audience) content.audience = normalizeDemoAudience(content.audience)
        }
      }
      return data
    } catch {
      throw new Error('本地学习数据无法读取，请检查浏览器中的演示数据。')
    }
  }

  function update(mutate: (data: LearningSnapshot) => void) {
    const data = read()
    mutate(data)
    localStorage.setItem(key, JSON.stringify(data))
  }

  return {
    async load() { return read() },
    async listResourceOptions() { return structuredClone(resourceOptions) },
    async loadAudienceOptions() { return structuredClone(audienceOptions) },
    async previewAudience(audience) { return matchAudience(audience) },
    async setCourseDisabled(id, disabled) {
      update((data) => {
        const course = data.courses.find((item) => item.course_id === id)
        if (!course?.versions.length) throw new Error('只有已有可用版本的课程可以变更启停状态。')
        course.status = disabled ? 'disabled' : 'active'
      })
    },
    async saveCourse(id, content, mode) {
      if (!content.name.trim()) throw new Error('请填写课程名称。')
      if (mode === 'version') requireValid(validateCourse(content))
      update((data) => {
        let record = data.courses.find((item) => item.course_id === id)
        if (!record) {
          record = { course_id: id, draft: null, versions: [] }
          data.courses.push(record)
        }
        if (mode === 'draft') {
          record.draft = content
          return
        }
        const version = Math.max(0, ...record.versions.map((item) => item.version)) + 1
        record.versions.push({ version, content })
        record.draft = null
      })
    },
    async deleteCourse(id) {
      update((data) => {
        if (data.routes.some((route) => containsCourse(route.draft, id) || containsCourse(route.published, id))) {
          throw new Error('该课程已被路线草稿或已发布路线引用，无法删除。')
        }
        if (data.courses.some((course) => course.course_id === id && course.versions.length)) {
          throw new Error('该课程已有可用版本，无法删除。')
        }
        data.courses = data.courses.filter((course) => course.course_id !== id)
      })
    },
    async saveRoute(id, content, mode) {
      if (!content.name.trim()) throw new Error('请填写路线名称。')
      update((data) => {
        if (mode === 'publish') requireValid(validateRoute(content, data.courses))
        let record = data.routes.find((item) => item.route_id === id)
        if (!record) {
          record = { route_id: id, draft: null, published: null }
          data.routes.push(record)
        }
        if (mode === 'draft') record.draft = content
        else {
          record.published = content
          record.draft = null
        }
      })
    },
    async deleteRoute(id) {
      update((data) => { data.routes = data.routes.filter((route) => route.route_id !== id) })
    },
  }
}
