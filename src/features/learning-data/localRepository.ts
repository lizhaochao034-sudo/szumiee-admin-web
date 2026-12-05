/**
 * @fileoverview 为本地演示工作区提供课程、版本和路线的浏览器存储。
 *
 * 数据按管理员 ID 隔离保存在 localStorage 的 szumiee.learning.demo.v1 键空间下，
 * 与 /api/auth/learning 的共享库接口没有数据交换。页面入口目前使用
 * sharedCourseRepository.ts，本文件保留为离线演示的数据层；
 * 损坏的记录会抛错而不是被覆盖，旧格式路线在读取时迁移到 STAGE_LEVELS 阶段。
 */

import { STAGE_LEVELS, type Stage, type StageLevel } from './types'
import { audienceOptions, matchAudience, normalizeDemoAudience } from './audienceDemo'
import { resourceOptions } from './resourceDemo'
import { createLearningDemo } from './demo'
import type { LearningRepository, LearningSnapshot, RouteContent } from './types'
import { validateCourse, validateRoute } from './validation'

/**
 * 阻止包含校验错误的本地演示写入。
 *
 * @param errors 当前变更的校验错误列表。
 * @throws 存在错误时抛出合并后的提示，update 因此不会写入存储。
 */
function requireValid(errors: string[]) {
  if (errors.length) throw new Error(errors.join(' '))
}

/**
 * 检查路线直接引用或通过前置关系引用课程。
 *
 * 前置课程同样算引用，因此仍被其他课程依赖的课程不能删除；草稿与已发布内容都要检查。
 *
 * @param content 待检查路线内容，可以为空。
 * @param id 课程 ID。
 * @returns 是否存在引用。
 */
function containsCourse(content: RouteContent | null, id: string): boolean {
  return content?.stages.some((stage) => stage.courses.some((course) => (course.course_id === id || course.prerequisite_id === id))) ?? false
}

/**
 * 按管理员隔离浏览器中的演示数据。
 *
 * 每个管理员使用独立的存储键；首次读取返回 demo.ts 的样例但不落盘，保存后才生成记录。
 * 读取到损坏数据时抛出提示并保留原值，避免静默覆盖已有内容。
 *
 * @param adminId 当前管理员 ID，用于区分演示快照。
 * @returns 本地演示数据的查询和写入入口。
 */
export function createLocalLearningRepository(adminId: string): LearningRepository {
  const key = 'szumiee.learning.demo.v1:' + adminId

  /**
   * 读取当前管理员的演示快照，首次使用时返回样例。
   *
   * 读取时顺带迁移旧格式：早期路线可能用 name 或路线级 level 保存阶段等级，
   * 这里按原顺序映射回 STAGE_LEVELS，偏好等级被占用时取尚未使用的等级；
   * 阶段数超过三级时无法迁移，整体报错。
   *
   * @returns 可供本地编辑的演示数据。
   * @throws 数据损坏或旧阶段数量超出支持范围时抛出错误，原值保持不变。
   */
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
                    // 旧格式的阶段等级可能写在 name 字段，或整条路线共用一个 level。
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

  /**
   * 在读取到的演示快照上应用变更，然后整体保存。
   *
   * 先读取再修改，只有 mutate 不抛错时才写回；校验失败时存储保持原样。
   *
   * @param mutate 对当前快照原地修改的函数。
   * @throws 读取、变更或存储失败时保留错误。
   */
  function update(mutate: (data: LearningSnapshot) => void) {
    const data = read()
    mutate(data)
    localStorage.setItem(key, JSON.stringify(data))
  }

  return {
    /**
     * 读取当前管理员的本地演示工作区。
     *
     * 每次调用都重新解析存储内容，返回的快照与存储互不影响，修改后需通过保存方法写回。
     *
     * @returns 包含课程和路线的独立快照。
     */
    async load() { return read() },
    /**
     * 返回演示资料目录的副本，供界面选择。
     *
     * @returns 可选的样例资料。
     */
    async listResourceOptions() { return structuredClone(resourceOptions) },
    /**
     * 返回学校、身份与学员选项的副本。
     *
     * @returns 演示路线的受众选项。
     */
    async loadAudienceOptions() { return structuredClone(audienceOptions) },
    /**
     * 预览演示受众条件匹配的学员名单。
     *
     * @param audience 路线中的受众条件。
     * @returns 匹配和排除的学员 ID。
     */
    async previewAudience(audience) { return matchAudience(audience) },
    /**
     * 变更至少有一个版本的演示课程的启停状态。
     *
     * 停用作用于已生成的版本而不是草稿，因此没有可用版本的课程不能变更状态。
     *
     * @param id 课程 ID。
     * @param disabled 是否停用课程。
     * @throws 课程不存在或没有可用版本时抛出错误。
     */
    async setCourseDisabled(id, disabled) {
      update((data) => {
        const course = data.courses.find((item) => item.course_id === id)
        if (!course?.versions.length) throw new Error('只有已有可用版本的课程可以变更启停状态。')
        course.status = disabled ? 'disabled' : 'active'
      })
    },
    /**
     * 保存课程草稿，或校验内容并生成递增的版本号。
     *
     * 草稿只要求名称非空，允许内容不完整；生成版本时校验全部必填项并清空草稿，
     * 因为草稿表示下一版待编辑的内容。
     *
     * @param id 课程 ID，记录不存在时创建。
     * @param content 管理员提交的课程内容。
     * @param mode draft 保存草稿，version 生成可用版本并清空草稿。
     * @throws 名称缺失或版本内容校验失败时抛出错误。
     */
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
    /**
     * 删除未被引用且没有可用版本的演示课程。
     *
     * 先检查路线引用（含前置关系），再检查可用版本，两项检查都通过才从存储中移除。
     *
     * @param id 待删除的课程 ID。
     * @throws 草稿或已发布路线仍引用课程，或者已有可用版本时抛出错误。
     */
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
    /**
     * 保存路线草稿，或校验安排后发布并清除草稿。
     *
     * 发布时会用当前课程目录校验课程版本与前置顺序，通过后覆盖上一次发布的快照，
     * 并清空草稿，表示已发布内容就是最新内容。
     *
     * @param id 路线 ID，记录不存在时创建。
     * @param content 管理员提交的路线内容。
     * @param mode draft 保存草稿，publish 发布。
     * @throws 路线缺少名称或发布校验失败时抛出错误。
     */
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
    /**
     * 从演示工作区移除对应路线及其草稿。
     *
     * 路线之间没有引用关系，因此直接移除记录，不做额外校验。
     *
     * @param id 待删除的路线 ID。
     */
    async deleteRoute(id) {
      update((data) => { data.routes = data.routes.filter((route) => route.route_id !== id) })
    },
  }
}
