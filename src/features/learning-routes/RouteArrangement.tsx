/**
 * @fileoverview 编排学习路线的阶段、课程顺序与先修关系，并展示选中课程的章节详情。
 *
 * 本组件只读写外层草稿，不直接调用仓储：所有改动经 edit 回调交给 RouteManagement
 * 或 SharedRouteManagement，落盘与发布也由外层负责。因此同一条编排会走三条路径：
 * 编辑字段先暂存到 pendingFields（尚未生效）；「应用」经 course-arrangement.ts 的
 * planArrangement 校验后合并进草稿；保存与发布再由外层补做名称校验和
 * ../learning-data/validation.ts 的 validateRoute 校验。切换选中项或保存前由 guard
 * 拦截未应用的调整。共享模式的课程引用 version 为 0，章节内容需经 loadCourse 按需读取。
 */

import SharedCourseAssignments from '../course-library/SharedCourseAssignments'
import LearningResourcesPanel from '../learning-data/LearningResourcesPanel'
import { STAGE_LEVELS } from '../learning-data/types'
import { DownOutlined, EllipsisOutlined, PlusOutlined, RightOutlined } from '@ant-design/icons'
import { Alert, Button, Empty, Input, Modal, Select, Space, Spin, Typography } from 'antd'
import { useEffect, useImperativeHandle, useLayoutEffect, useState, type Ref } from 'react'
import type { CourseContent, CourseRecord, CourseRef, CourseVersion, RouteContent, Stage, StageLevel } from '../learning-data/types'

import { arrangementCount, planArrangement, prerequisiteOptions, type ArrangementFields, type ArrangementTransform } from './course-arrangement'
import './route-arrangement.css'

const { Text } = Typography

/**
 * 待应用调整的续行操作。
 *
 * guard 在用户确认如何处理当前调整后调用，参数是把调整合并进草稿的转换。
 */
type GuardAction = (transform: ArrangementTransform) => void

/**
 * 父组件持有的编排句柄，用于在切换路线、保存或发布前处理未应用的调整。
 *
 * 实现只暴露 guard：它可能同步执行回调，也可能先弹出确认框；回调收到的转换
 * 用于把当前调整原子地合并进草稿。
 */
export type RouteArrangementHandle = { guard: (next: GuardAction) => void }

/**
 * 保持路线内容不变。
 *
 * 无需调整或用户放弃调整时以它占位，让 guard 的回调签名保持统一。
 *
 * @param value 当前路线内容。
 * @returns 不经转换的原路线。
 */
const keepArrangement: ArrangementTransform = (value) => value

/**
 * 编排面板的输入契约。
 *
 * content 来自外层草稿；edit 缺省即只读，readOnly 会进一步关闭新建课程等入口；
 * shared 决定课程引用按目录当前内容还是按固定版本读取。
 */
type ArrangementProps = {
  content: RouteContent
  courses: CourseRecord[]
  edit?: (transform: (content: RouteContent) => RouteContent) => void
  disabled?: boolean
  readOnly?: boolean
  shared?: boolean
  loadCourse?: (courseId: string, signal: AbortSignal) => Promise<CourseRecord>
  ref?: Ref<RouteArrangementHandle>
  onPendingChange?: (pending: boolean) => void
  selection?: { stageId: string; courseId: string }
  onCreateCourse?: (stageId: string) => void
  enableEdit?: () => void
  onEditSharedChapter?: (target: { courseId: string; chapterId: string }) => void
  onEditChapter?: (target: { courseId: string; chapterId: string; version: number }) => void
}

/**
 * 读取阶段在按钮、下拉框和弹窗标题中使用的标签。
 *
 * 阶段没有独立名称，展示文案直接取等级（初阶、中阶、高阶），与 STAGE_LEVELS 的
 * 顺序一起决定看板中的排列顺序。
 *
 * @param stage 要展示的阶段。
 * @returns 阶段的等级标签。
 */
function stageName(stage: Stage) {
  return stage.level
}

/**
 * 把课程版本转换为选项。
 *
 * @param version 包含版本号和课程名称的固定版本。
 * @returns 可用于课程版本选择的值与标签。
 */
function versionOption(version: CourseVersion) {
  return { value: version.version, label: 'v' + version.version + ' · ' + version.content.name }
}

/**
 * 清除指向已移除课程的前置依赖。
 *
 * @param stages 需要保留的阶段。
 * @param removedIds 已移除的课程标识集合。
 * @returns 清理依赖后的阶段列表。
 */
function clearPrerequisites(stages: Stage[], removedIds: Set<string>) {
  return stages.map((stage) => ({ ...stage, courses: stage.courses.map((ref) =>
    ref.prerequisite_id !== null && removedIds.has(ref.prerequisite_id) ? { ...ref, prerequisite_id: null } : ref) }))
}

/**
 * 展示路线阶段、课程和章节，并提供草稿编排。
 * 共享模式可只传选课所需的目录摘要，章节只在选课后读取；本地模式展示固定版本。
 *
 * @param props 路线内容、课程目录、编辑与按需加载接口。
 * @returns 由阶段、课程和课程详情组成的编排界面。
 */
export default function RouteArrangement({ content, courses, edit: editRoute, disabled, readOnly = false, shared = false, ref, onPendingChange, selection, onCreateCourse, enableEdit, onEditChapter, onEditSharedChapter, loadCourse }: ArrangementProps) {
  const [stageId, setStageId] = useState<string | null>(selection?.stageId ?? null)
  const [courseId, setCourseId] = useState<string | null>(selection?.courseId ?? null)
  const [versionsOpen, setVersionsOpen] = useState(false)
  const [addingTo, setAddingTo] = useState<string | null>(null)
  const [pendingFields, setPendingFields] = useState<ArrangementFields | null>(null)
  const [showFieldError, setShowFieldError] = useState(false)
  const [guardAction, setGuardAction] = useState<GuardAction | null>(null)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  // 只读预览复用同一套渲染，抽走编辑回调后，后续按钮与 guard 分支自然失效。
  const edit = readOnly ? undefined : editRoute
  const { stages } = content
  // 选中阶段被移除后回退到首个阶段，避免阶段面板和课程列表同时空置。
  const stage = stages.find((item) => item.stage_id === stageId) ?? stages[0]
  const addStageIndex = stages.findIndex((item) => item.stage_id === addingTo)
  const addTarget = stages[addStageIndex]
  // 选中课程被删除或移到其他阶段后回退到当前阶段首门课程。
  const selected = stage?.courses.find((item) => item.course_id === courseId) ?? stage?.courses[0]
  const selectedIndex = stage && selected ? stage.courses.indexOf(selected) : -1
  const catalog = new Map(courses.map((item) => [item.course_id, item]))
  const references = stages.flatMap((item) => item.courses)
  /**
   * 根据路线引用查找已保存的固定课程版本。
   *
   * 共享课程的引用不绑定版本，version 为 0 只是排课数据结构中的占位，
   * 这里返回 undefined，由 courseContent 改用目录中的当前内容。
   *
   * @param ref 路线中的课程引用。
   * @returns 匹配的固定版本；共享引用或版本已缺失时为 undefined。
   */
  const pinned = (ref: CourseRef) => ref.version === 0 ? undefined
    : catalog.get(ref.course_id)?.versions.find((version) => version.version === ref.version)
  /**
   * 从目录中读取课程引用对应的内容。
   *
   * @param ref 带固定版本号或共享引用标记的课程。
   * @returns 共享课程的目录内容或本地固定版本内容。
   */
  const courseContent = (ref: CourseRef) => ref.version === 0 ? catalog.get(ref.course_id)?.databaseContent : pinned(ref)?.content
  /**
   * 生成课程引用的可读名称。
   *
   * @param ref 要展示的课程引用。
   * @returns 课程名称，缺失时依次回退到草稿名称和标识。
   */
  const displayName = (ref: CourseRef) => courseContent(ref)?.name || catalog.get(ref.course_id)?.draft?.name || ref.course_id
  const selectedVersion = selected ? pinned(selected) : undefined
  // 版本 0 表示共享课程的当前内容，章节需要单独读取，不能直接从目录取版本内容。
  const databaseCourse = selected?.version === 0
  // 只有共享模式且外层提供加载器时才发起详情请求，本地固定版本直接读目录。
  const detailId = shared && databaseCourse && loadCourse ? selected.course_id : undefined
  // 重试序号既用于重新发起失败的请求，也参与下面的过期响应判断。
  const [attempt, setAttempt] = useState(0)
  const [loaded, setLoaded] = useState<{ id: string; attempt: number; value?: CourseContent; error?: string }>()
  // id 与重试序号同时匹配才采用缓存结果：切换课程、退出共享模式或点击重试后，
  // 上一次请求的迟到响应会在这里被丢弃，不会覆盖当前课程的加载状态。
  const detail = loaded?.id === detailId && loaded?.attempt === attempt ? loaded : undefined
  // 共享课程读取完成前保持为空，界面显示加载或错误提示，而不是其他课程的章节。
  const selectedContent = detailId ? detail?.value : selected ? courseContent(selected) : undefined

  // detailId、加载器或重试序号变化时重新请求；清理阶段中止上一次请求，
  // 与上面的守卫一起保证只渲染最新一次结果。
  useEffect(() => {
    if (!detailId || !loadCourse) return
    const controller = new AbortController()
    void loadCourse(detailId, controller.signal).then((record) => {
      // 响应必须指向当前选中的课程，否则按过期结果处理。
      if (!record.databaseContent || record.course_id !== detailId) throw new Error('未读取到所选课程详情。')
      if (!controller.signal.aborted) setLoaded({ id: detailId, attempt, value: record.databaseContent })
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setLoaded({ id: detailId, attempt, error: error instanceof Error ? error.message : '课程内容不可用。' })
    })
    return () => controller.abort()
  }, [detailId, loadCourse, attempt])
  const selectedPrerequisite = selected?.prerequisite_id
    ? references.find((ref) => ref.course_id === selected.prerequisite_id)
    : undefined
  // 发布校验跨阶段比较位置，前置候选与发布校验使用相同的遍历顺序。
  const earlier = references.slice(0, selected ? references.indexOf(selected) : 0)
  // 与 ../learning-data/validation.ts 的 validateRoute 同序判断：前置必须出现在当前
  // 课程之前。这里只做展示提示，实际应用时 planArrangement 会拒绝仍无效的前置设置。
  const invalidPrerequisite = Boolean(selected?.prerequisite_id != null && !earlier.some((ref) => ref.course_id === selected.prerequisite_id))
  const used = new Set(references.map((ref) => ref.course_id))
  // 添加候选排除已被本路线引用的课程；共享模式要求课程已发布且能读到当前内容，
  // 本地模式要求课程未停用且至少有一个固定版本。
  const availableCourses = courses.filter((item) => !used.has(item.course_id) && (shared ? item.databaseStatus === 'active' && !!item.databaseContent
    : item.status !== 'disabled' && item.versions.length > 0))

  const baseFields = stage && selected ? {
    stageId: stage.stage_id, order: String(selectedIndex + 1), prerequisiteId: selected.prerequisite_id,
  } : null
  // 三项字段都与草稿不同才算待应用调整，guard 依赖这个判断决定是否拦截。
  const fields = pendingFields ?? baseFields
  const pending = Boolean(edit && fields && baseFields && (
    fields.stageId !== baseFields.stageId || fields.order !== baseFields.order || fields.prerequisiteId !== baseFields.prerequisiteId
  ))
  // 位置上限随目标阶段变化：换阶段时先按目标阶段重算，再允许输入。
  const destination = stages.find((item) => item.stage_id === fields?.stageId)
  const maxOrder = destination && selected ? arrangementCount(destination, selected.course_id) : 0
  // 前置候选来自同一份试排结果，下拉里能选到的课程都是校验会接受的。
  const candidates = selected && fields ? prerequisiteOptions(stages, selected.course_id, fields) : []
  // 试排与校验在渲染期完成，错误提示、位置上限和前置候选因此都基于同一份输入。
  const result = selected && fields && pending ? planArrangement(content, selected.course_id, fields) : null
  const issue = result && 'error' in result ? result.error : null
  // 已选前置不在候选中（例如顺序被调后）时标红，但保留原值让用户看到冲突项。
  const invalidSelection = fields?.prerequisiteId != null && !candidates.some((item) => item.course_id === fields.prerequisiteId)
  // 删除弹窗需要预先列出会被清空前置关系的课程，确认后再执行删除。
  const deleteTarget = references.find((item) => item.course_id === deleteId)
  const deleteDependents = deleteTarget ? references.filter((item) => item !== deleteTarget && item.prerequisite_id === deleteId) : []
  /**
   * 查找路线内引用的课程名称。
   *
   * @param id 用于匹配现有路线引用的课程标识。
   * @returns 引用的展示名称或课程不存在提示。
   */
  const courseName = (id: string) => {
    const item = references.find((item) => item.course_id === id)
    return item ? displayName(item) : '课程不存在'
  }
  // 把 planArrangement 的错误码翻译成提示；dependents 需要列出受影响的课程名称。
  const issueText = issue === 'stage' ? '请选择有效的阶段。'
    : issue === 'order' ? '请输入 1 到 ' + maxOrder + ' 之间的整数。'
    : issue === 'prerequisite' ? '前置课程必须排在当前课程之前。'
    : result && 'ids' in result ? '此位置会使以下课程的前置关系失效：' + result.ids.map(courseName).join('、') + '。请调整顺序。'
    : null

  /**
   * 拦截可能丢失当前编排调整的操作。
   *
   * @param next 接收已确认转换并继续执行的回调。
   */
  function guard(next: GuardAction) {
    // 有未应用调整时先让用户选择处理方式，转换统一在 applyArrangement 中执行。
    if (pending) setGuardAction(() => next)
    else {
      // 无需拦截时清掉可能残留的暂存字段，避免旧表单值带到下一次操作。
      if (pendingFields) clearPending()
      next(keepArrangement)
    }
  }

  // 句柄只暴露 guard，让外层在切换、保存前先处理未应用的调整。
  useImperativeHandle(ref, () => ({ guard }))
  // 在绘制前同步外层的未保存状态，导航守卫据此拦截离开。
  useLayoutEffect(() => { onPendingChange?.(pending) }, [onPendingChange, pending])
  // 卸载时复位，避免离开页面后仍以旧状态拦截导航。
  useLayoutEffect(() => () => { onPendingChange?.(false) }, [onPendingChange])

  /**
   * 清空尚未应用的课程编排字段及其错误提示。
   */
  function clearPending() {
    setPendingFields(null)
    setShowFieldError(false)
  }

  /**
   * 记录尚未应用的编排字段。
   * 输入变化后清除旧错误，等用户再次尝试应用时校验。
   *
   * @param next 当前表单中的目标阶段、顺序和前置课程。
   */
  function changeFields(next: ArrangementFields) {
    setPendingFields(next)
    setShowFieldError(false)
  }

  /**
   * 把经 planArrangement 校验过的编排应用到路线草稿。
   *
   * 校验失败时只标记字段错误，不改动草稿；成功后同步选中的阶段与课程，
   * 并把同一转换传给 next，让调用方在应用后的内容上继续操作。
   *
   * @param next 应用成功后继续执行的回调，缺省时只更新草稿。
   */
  function applyArrangement(next?: GuardAction) {
    if (!edit || disabled || !fields || !selected || !result) return
    if ('error' in result) {
      setShowFieldError(true)
      return
    }
    edit(result.transform)
    setStageId(fields.stageId)
    setCourseId(selected.course_id)
    clearPending()
    setGuardAction(null)
    next?.(result.transform)
  }

  /**
   * 对当前阶段应用不可变更新。
   *
   * @param transform 根据阶段当前值计算下一状态的转换。
   */
  function updateStage(transform: (item: Stage) => Stage) {
    if (!stage) return
    edit?.((value) => ({ ...value, stages: value.stages.map((item) => item.stage_id === stage.stage_id ? transform(item) : item) }))
  }

  /**
   * 修改选中阶段的等级。
   * 与目标等级已存在的阶段互换等级，课程跟随原有阶段标识，并按等级重新排序。
   *
   * @param level 用户选择的目标阶段等级。
   */
  function changeStageLevel(level: StageLevel) {
    if (!edit || !stage || disabled || level === stage.level) return
    guard(() => {
      setStageId(stage.stage_id)
      edit((value) => {
        const current = value.stages.find((item) => item.stage_id === stage.stage_id)
        if (!current || current.level === level) return value
        return {
          ...value,
          stages: value.stages.map((item) => {
            if (item.stage_id === current.stage_id) return { ...item, level }
            if (item.level === level) return { ...item, level: current.level }
            return item
          }).sort((a, b) => STAGE_LEVELS.indexOf(a.level) - STAGE_LEVELS.indexOf(b.level)),
        }
      })
    })
  }

  /**
   * 更新选中课程的路线引用。
   *
   * @param transform 根据已有引用生成新引用的函数。
   */
  function updateReference(transform: (ref: CourseRef) => CourseRef) {
    if (!selected) return
    updateStage((item) => ({ ...item, courses: item.courses.map((ref) => ref.course_id === selected.course_id ? transform(ref) : ref) }))
  }

  /**
   * 新建一个尚未使用等级的阶段并选中。
   * 没有可用等级时保持现有草稿。
   */
  function addStage() {
    const level = STAGE_LEVELS.find((value) => !stages.some((item) => item.level === value))
    if (!level) return
    const stage_id = crypto.randomUUID()
    edit?.((value) => ({ ...value, stages: [...value.stages, { stage_id, level, courses: [] }].sort((a, b) => STAGE_LEVELS.indexOf(a.level) - STAGE_LEVELS.indexOf(b.level)) }))
    setStageId(stage_id)
    setCourseId(null)
  }

  /**
   * 确认后移除所选阶段并清理指向其课程的前置关系。
   *
   * @param transform 用户刚确认的编排转换，用于计算阶段实际包含的课程。
   */
  function removeStage(transform: ArrangementTransform) {
    const target = transform(content).stages.find((item) => item.stage_id === stage?.stage_id)
    if (!target) return
    const message = target.courses.length ? '阶段内的课程引用也将移除，其他课程指向这些引用的前置关系将清空。' : '确定移除该阶段？'
    if (!window.confirm(message)) return
    const removedIds = new Set(target.courses.map((item) => item.course_id))
    edit?.((value) => ({ ...value, stages: clearPrerequisites(value.stages.filter((item) => item.stage_id !== target.stage_id), removedIds) }))
    if (fields?.stageId === target.stage_id || transform === keepArrangement) {
      setStageId(null)
      setCourseId(null)
    }
  }

  /**
   * 从路线移除指定课程引用并清理相关前置依赖。
   *
   * @param id 要移除的课程标识。
   */
  function removeCourse(id: string) {
    const removedIds = new Set([id])
    edit?.((value) => ({ ...value, stages: clearPrerequisites(value.stages.map((item) => ({
      ...item, courses: item.courses.filter((ref) => ref.course_id !== id),
    })), removedIds) }))
    if (selected?.course_id === id) setCourseId(null)
    setDeleteId(null)
  }

  /**
   * 完成删除前的编排确认。
   * 应用待定调整后若发现依赖列表变化，则重新展示详情供确认。
   *
   * @param id 本次已确认要移除的课程标识。
   */
  function confirmDelete(id: string) {
    if (!pending) {
      removeCourse(id)
      return
    }
    setDeleteId(null)
    guard((transform) => {
      const changed = transform(content).stages.flatMap((stage) => stage.courses)
        .filter((item) => item.course_id !== id && item.prerequisite_id === id)
      const confirmed = new Set(deleteDependents.map((item) => item.course_id))
      // 若应用调整后依赖列表改变，先展示新列表再要求确认。
      if (changed.length !== confirmed.size || changed.some((item) => !confirmed.has(item.course_id))) setDeleteId(id)
      else removeCourse(id)
    })
  }

  // 三栏看板：阶段、阶段内课程、选中课程详情。三栏各自滚动，窄屏折行由
  // route-management.css 的容器查询处理；编排字段、版本弹窗、删除确认与 guard
  // 确认框都按状态条件挂在这里。
  return <div className="lr-board">
    <section className="lr-panel">
      <h2 className="lr-colhead">阶段</h2>
      <div className="lr-scroll" role="region" aria-label="学习阶段" tabIndex={0}>
      {stages.length ? <div className="lr-choices" role="group" aria-label="选择阶段">
        {stages.map((item) => <Button key={item.stage_id} aria-pressed={stage === item} type="text"
          onClick={() => { if (stage !== item) guard(() => { setStageId(item.stage_id); setCourseId(null) }) }}>
          <span>{stageName(item)}</span><span className="lr-choice-suffix">{item.courses.length} 门</span>
        </Button>)}
      </div> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无阶段" />}
      {edit && stage && <div className="lr-stage-edit">
        <label>阶段等级<Select aria-label="阶段等级" value={stage.level} disabled={disabled}
          options={STAGE_LEVELS.map((level) => ({ value: level, label: level }))}
          onChange={changeStageLevel} /></label>
        <Text type="secondary">选择已有等级会互换两个阶段的等级。</Text>
        <Space wrap size={4}>
          <Button size="small" danger type="text" disabled={disabled} onClick={() => guard(removeStage)}>移除阶段</Button>
        </Space>
      </div>}
      {edit && <Button className="lr-add-action" type="link" size="small" icon={<PlusOutlined />} disabled={disabled || stages.length >= STAGE_LEVELS.length} onClick={() => guard(addStage)}>新建阶段</Button>}
      </div>
    </section>
    <section className="lr-panel">
      <h2 className="lr-colhead">课程 · {stage?.courses.length ?? 0}</h2>
      <div className="lr-scroll" role="region" aria-label="阶段课程列表" tabIndex={0}>
      {stage?.courses.length ? <div className="lr-choices" role="group" aria-label="选择课程">
        {stage.courses.map((item, index) => <div className="lr-course-row" key={item.course_id + ':' + index}>
          <Button className={edit ? 'lr-course-row-select lr-course-row-select-edit' : 'lr-course-row-select'} aria-pressed={selected === item}
            type="text" onClick={() => {
              if (selected !== item) guard((transform) => {
                const nextStage = transform(content).stages.find((candidate) => candidate.courses.some((course) => course.course_id === item.course_id))
                if (nextStage) setStageId(nextStage.stage_id)
                setCourseId(item.course_id)
              })
            }}>
            <span>{displayName(item)}</span>{item.version !== 0 && <span className="lr-choice-suffix">v{item.version}</span>}
          </Button>
          {edit && <Button className="lr-course-row-menu" size="small" icon={<EllipsisOutlined />} aria-label={'删除课程：' + displayName(item)}
            title="删除课程" aria-haspopup="dialog" disabled={disabled} onClick={() => setDeleteId(item.course_id)} />}
        </div>)}
      </div> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={stage ? '当前阶段暂无课程' : '请选择阶段'} />}
      {stage && (readOnly || onCreateCourse || edit || enableEdit) && <div className="lr-course-additions">
        {(readOnly || onCreateCourse) && <Button type="dashed" icon={<PlusOutlined />} disabled={readOnly || disabled} onClick={() => guard(() => onCreateCourse?.(stage.stage_id))}>新建课程</Button>}
        {(readOnly || edit || enableEdit) && <Button type="link" disabled={readOnly || disabled} onClick={() => guard(() => {
          enableEdit?.()
          setAddingTo(stage.stage_id)
        })}>从课程库添加已有课程</Button>}
      </div>}
      </div>
    </section>
    <section className="lr-panel lr-detail">
      <div className="lr-detail-head">
        <div>
          <h2>{selected ? displayName(selected) : '课程章节'}</h2>
          {selected && (!databaseCourse || selectedContent || selected.prerequisite_id) && <p>
            {(!databaseCourse || selectedContent) && <>{selectedContent?.chapters.length ?? 0}章 · {selectedContent?.chapters.reduce((sum, chapter) => sum + chapter.tasks.length, 0) ?? 0}项任务</>}
            {!shared && (!databaseCourse || selected.prerequisite_id) && <>{(!databaseCourse || selectedContent) && ' · '}前置：{selectedPrerequisite ? displayName(selectedPrerequisite) : selected.prerequisite_id ? '课程不存在' : '无'}{!databaseCourse && invalidPrerequisite && '（无效）'}</>}
          </p>}
        </div>
        {selected && !databaseCourse && <Button disabled={disabled} onClick={() => setVersionsOpen(true)} aria-label={'课程引用版本 v' + selected.version}>v{selected.version} <DownOutlined /></Button>}
      </div>
      <div className="lr-scroll" role="region" aria-label="课程章节与详情" tabIndex={0}>
      {selected && stage ? <div className="lr-course-detail">
        {detailId && !detail && <div role="status"><Spin size="small" /> 正在加载课程详情…</div>}
        {detail?.error && <Alert type="error" showIcon title={detail.error}
          action={<Button size="small" onClick={() => setAttempt((value) => value + 1)}>重试</Button>} />}
        {!detailId && !selectedContent && <Alert type="error" showIcon title={databaseCourse ? '课程内容不可用' : '引用的课程版本不可用'} />}
        {edit && fields && <fieldset className="lr-course-arrangement"><legend>本路线安排</legend>
          <div className="lr-arrangement-controls">
            <div className="lr-select-field"><Text>阶段</Text><Select aria-label="所在阶段" disabled={disabled}
              status={showFieldError && issue === 'stage' ? 'error' : undefined} value={fields.stageId}
              options={stages.map((item) => ({ value: item.stage_id, label: stageName(item) }))}
              onChange={(id) => {
                const target = stages.find((item) => item.stage_id === id)
                if (target) changeFields({ ...fields, stageId: id,
                  order: String(id === stage.stage_id ? selectedIndex + 1 : arrangementCount(target, selected.course_id)) })
              }} /></div>
            <label className="lr-select-field">顺序<Input aria-label="课程顺序" className="lr-arrangement-order" type="number" inputMode="numeric"
              min={1} max={maxOrder} step={1} value={fields.order} disabled={disabled}
              status={showFieldError && issue === 'order' ? 'error' : undefined} onChange={(event) => changeFields({ ...fields, order: event.target.value })} /></label>
            {!shared && <div className="lr-select-field"><Text>前置</Text><Select aria-label="前置课程" disabled={disabled}
              status={invalidSelection ? 'error' : undefined} value={fields.prerequisiteId ?? ''}
              options={[
                { value: '', label: '无前置' },
                ...candidates.map((item) => ({ value: item.course_id, label: displayName(item) })),
                ...(invalidSelection && fields.prerequisiteId ? [{ value: fields.prerequisiteId, label: courseName(fields.prerequisiteId) + '（位置无效）', disabled: true }] : []),
              ]}
              onChange={(id) => changeFields({ ...fields, prerequisiteId: id || null })} /></div>}
            <Button className="lr-arrangement-apply" disabled={disabled || !pending} onClick={() => applyArrangement()}>应用</Button>
          </div>
          {showFieldError && issueText && <div role="alert"><Text type="danger">{issueText}</Text></div>}
          {!showFieldError && invalidSelection && <Text type="warning">请调整顺序或更换前置课程。</Text>}
        </fieldset>}
        {selectedContent && <CourseDetail key={selected.course_id + ':' + selected.version} courseId={selected.course_id} shared={Boolean(databaseCourse)} content={selectedContent} version={selectedVersion?.version} disabled={disabled}
          editSharedChapter={databaseCourse && onEditSharedChapter ? (chapterId) => guard(() => onEditSharedChapter({ courseId: selected.course_id, chapterId })) : undefined}
          openEditor={!readOnly && !databaseCourse && onEditChapter && catalog.get(selected.course_id)?.status !== 'disabled'
            ? (chapterId) => guard(() => onEditChapter({ courseId: selected.course_id, chapterId, version: selected.version })) : undefined} />}
      </div> : <p className="lr-panel-empty">{stage ? '当前阶段暂无课程。' : '请选择阶段。'}</p>}
      </div>
    </section>
    {deleteTarget && <Modal open title="删除课程" cancelText="取消" okText="删除课程" okButtonProps={{ danger: true, disabled }}
      onCancel={() => setDeleteId(null)} onOk={() => confirmDelete(deleteTarget.course_id)}>
      <p>确定从当前路线草稿中删除「{displayName(deleteTarget)}」？课程库和已发布路线不受影响。</p>
      {deleteDependents.length > 0 && <>
        <p>确认后，以下课程指向该课程的前置关系将被清空：</p>
        <ul>{deleteDependents.map((item) => <li key={item.course_id}>{displayName(item)}</li>)}</ul>
      </>}
    </Modal>}
    {guardAction && <Modal open title="课程安排尚未应用" onCancel={() => setGuardAction(null)}
      footer={<Space wrap>
        <Button onClick={() => setGuardAction(null)}>继续编辑</Button>
        <Button onClick={() => {
          setGuardAction(null)
          clearPending()
          guardAction(keepArrangement)
        }}>放弃调整</Button>
        <Button type="primary" disabled={disabled} onClick={() => applyArrangement(guardAction)}>应用并继续</Button>
      </Space>}>
      <p>当前课程的阶段、顺序或前置设置尚未应用。请选择如何处理。</p>
      {showFieldError && issueText && <div role="alert"><Text type="danger">{issueText}</Text></div>}
    </Modal>}
    {selected && !databaseCourse && versionsOpen && <Modal open title="课程版本" onCancel={() => setVersionsOpen(false)}
      footer={<Button onClick={() => setVersionsOpen(false)}>关闭</Button>}>
      <div className="lr-dialog-fields">
        <Text>本路线引用 v{selected.version}{selectedVersion ? ' · ' + selectedVersion.content.name : '（不可用）'}</Text>
        <Text type="secondary">已保存版本：{catalog.get(selected.course_id)?.versions.map((version) => 'v' + version.version).join('、') || '无'}</Text>
        {catalog.get(selected.course_id)?.status === 'disabled' && <Text type="secondary">课程已停用，现有固定版本仍可查看。</Text>}
        {edit && catalog.get(selected.course_id)?.status !== 'disabled' && <UpgradeVersion key={selected.course_id + ':' + selected.version} disabled={disabled} current={selected.version}
          versions={catalog.get(selected.course_id)?.versions ?? []}
          adopt={(version) => { updateReference((ref) => ({ ...ref, version })); setVersionsOpen(false) }} />}
      </div>
    </Modal>}
    {edit && addTarget && <AddCourseDialog key={addTarget.stage_id} stage={stageName(addTarget)} courses={availableCourses} shared={shared} onCancel={() => setAddingTo(null)}
      add={(ref) => {
        edit((value) => ({ ...value, stages: value.stages.map((item) => item.stage_id === addTarget.stage_id
          ? { ...item, courses: [...item.courses, ref] } : item) }))
        setStageId(addTarget.stage_id)
        setCourseId(ref.course_id)
        setAddingTo(null)
      }} />}
  </div>
}

/**
 * 从课程目录选择要追加的引用。
 * 共享课程使用无固定版本的引用，本地课程必须选择已保存的固定版本。
 *
 * @param props 目标阶段、可添加课程、模式与表单回调。
 * @returns 添加课程的弹窗。
 */
function AddCourseDialog({ stage, courses, shared, onCancel, add }: {
  stage: string; courses: CourseRecord[]; shared: boolean; onCancel: () => void; add: (ref: CourseRef) => void
}) {
  const [courseId, setCourseId] = useState<string>()
  const [version, setVersion] = useState<number>()
  const record = courses.find((item) => item.course_id === courseId)
  const versions = record?.versions.slice().sort((left, right) => right.version - left.version) ?? []
  const chosenVersion = shared && record?.databaseContent ? 0 : versions.find((item) => item.version === version)?.version

  return <Modal open className="lr-add-course" title={'从课程库添加 · ' + stage} onCancel={onCancel} cancelText="取消" okText="添加到草稿" okButtonProps={{ disabled: !record || chosenVersion === undefined }}
    onOk={() => { if (record && chosenVersion !== undefined) add({ course_id: record.course_id, version: chosenVersion, prerequisite_id: null }) }}>
    {courses.length ? <div className="lr-dialog-fields">
      <div className="lr-select-field"><Text>课程</Text><Select aria-label="选择课程" showSearch={{ optionFilterProp: 'label' }} placeholder="选择课程库中的课程"
        value={courseId} options={courses.map((item) => ({ value: item.course_id, label: (shared ? item.databaseContent?.name : item.versions.reduce((latest, next) => latest.version > next.version ? latest : next).content.name) || item.course_id }))}
        onChange={(id) => { setCourseId(id); setVersion(undefined) }} /></div>
      {!shared && <div className="lr-select-field"><Text>固定版本</Text><Select aria-label="选择固定版本" disabled={!record} placeholder="选择要引用的已保存版本"
        value={version} options={versions.map(versionOption)} onChange={setVersion} /></div>}
    </div> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={shared ? '暂无可添加的课程。每条路线只能引用同一课程一次。' : '暂无可添加的课程。课程须有可用版本，且每条路线只能引用一次。'} />}
  </Modal>
}

/**
 * 提供将本地课程引用升级到较新版本的操作。
 * 用户选中并采用后才更新草稿。
 *
 * @param props 已保存版本、当前引用版本和采用回调。
 * @returns 版本升级控件，无较新版本时为 null。
 */
function UpgradeVersion({ versions, current, adopt, disabled }: {
  versions: CourseVersion[]; current: number; adopt: (version: number) => void; disabled?: boolean
}) {
  const [version, setVersion] = useState<number>()
  const newer = versions.filter((item) => item.version > current).sort((left, right) => right.version - left.version)
  if (!newer.length) return null
  return <div className="lr-select-field">
    <Text>升级引用版本</Text>
    <div className="lr-upgrade">
      <Select aria-label="选择升级版本" placeholder="选择较新版本" disabled={disabled} value={version} options={newer.map(versionOption)} onChange={setVersion} />
      <Button disabled={disabled || !newer.some((item) => item.version === version)} onClick={() => { if (version !== undefined) adopt(version) }}>采用版本</Button>
    </div>
  </div>
}

/**
 * 展示课程章节、任务和相关资源。
 * 共享课程同时展示大作业入口；章节维护根据调用方提供的回调开放。
 *
 * @param props 课程内容、版本和章节编辑回调。
 * @returns 对应课程或当前章节的详情。
 */
function CourseDetail({ courseId, shared, content, version, openEditor, editSharedChapter, disabled }: { courseId: string; shared: boolean; content: CourseContent; version?: number; openEditor?: (chapterId: string) => void; editSharedChapter?: (chapterId: string) => void; disabled?: boolean }) {
  const [chapterId, setChapterId] = useState<string | null>(null)
  const chapter = content.chapters.find((item) => item.chapter_id === chapterId)
  if (chapter) return <>
    <div className="lr-chapter-heading">
      <Button onClick={() => setChapterId(null)}>← 返回章节</Button>
      <strong>{chapter.displayNo || ('第' + chapter.no + '章')} · {chapter.name}</strong>
      {openEditor && <Button disabled={disabled} onClick={() => openEditor(chapter.chapter_id)}>维护章节任务</Button>}
      {editSharedChapter && <Button disabled={disabled} onClick={() => editSharedChapter(chapter.chapter_id)}>编辑本章任务</Button>}
    </div>
    {version !== undefined && <Text type="secondary">正在查看路线引用的 v{version}</Text>}
    {!shared && version === undefined && chapter.description && <div className="lr-description">{chapter.description}</div>}
    {shared && <strong>本章任务</strong>}
    {chapter.tasks.length ? <ol className="lr-tasks">
      {chapter.tasks.map((task, index) => <li key={task.task_id}>
        <span className="lr-number" aria-hidden={version !== undefined}>{task.displayNo || (version === undefined ? task.no : index + 1)}</span>
        <div><Text strong>{task.name}</Text>
          <div><Text type="secondary">预计 {task.estimated_minutes} 分钟 · {task.counts_toward_progress ? '计入进度' : '不计入进度'}</Text></div>
          {task.description && <div className="lr-description">{task.description}</div>}
        </div>
      </li>)}
    </ol> : <Text type="secondary">本章暂无任务</Text>}
    {shared && <LearningResourcesPanel courseId={courseId} content={content} chapter={chapter} />}
  </>
  return <>
    <div className="lr-chapter-heading"><strong>课程章节</strong><Text type="secondary">{openEditor ? '点击章节维护任务' : '点击章节查看任务'}</Text></div>
    {content.chapters.length ? <div className="lr-chapters">
      {content.chapters.map((item) => <button key={item.chapter_id} type="button" disabled={disabled} onClick={() => openEditor ? openEditor(item.chapter_id) : setChapterId(item.chapter_id)}>
        <span className="lr-number" aria-hidden={version !== undefined}>{item.displayNo || item.no}</span>
        <strong>{item.name}</strong><small>{item.tasks.length}项任务</small><RightOutlined aria-hidden />
      </button>)}
    </div> : <Text type="secondary">暂无章节</Text>}
    {content.description && <details className="lr-course-description">
      <summary>课程说明</summary><div className="lr-description">{content.description}</div>
    </details>}
    {shared && <div className="lr-course-extras">
      <SharedCourseAssignments courseId={courseId} readOnly />
      <LearningResourcesPanel courseId={courseId} content={content} collapsible />
    </div>}
  </>
}
