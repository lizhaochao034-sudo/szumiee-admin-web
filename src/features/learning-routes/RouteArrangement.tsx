import LearningResourcesPanel from '../learning-data/LearningResourcesPanel'
import { STAGE_LEVELS } from '../learning-data/types'
import { DownOutlined, EllipsisOutlined, PlusOutlined, RightOutlined } from '@ant-design/icons'
import { Alert, Button, Empty, Input, Modal, Select, Space, Typography } from 'antd'
import { useImperativeHandle, useLayoutEffect, useState, type Ref } from 'react'
import type { CourseContent, CourseRecord, CourseRef, CourseVersion, RouteContent, Stage } from '../learning-data/types'

import { arrangementCount, planArrangement, prerequisiteOptions, type ArrangementFields, type ArrangementTransform } from './course-arrangement'
import './route-arrangement.css'

const { Text } = Typography

type GuardAction = (transform: ArrangementTransform) => void

/** 暂存有未应用调整的操作，确认后提供适用于当前路线的转换。 */
export type RouteArrangementHandle = { guard: (next: GuardAction) => void }

const keepArrangement: ArrangementTransform = (value) => value

type ArrangementProps = {
  content: RouteContent
  courses: CourseRecord[]
  edit?: (transform: (content: RouteContent) => RouteContent) => void
  disabled?: boolean
  readOnly?: boolean
  shared?: boolean
  ref?: Ref<RouteArrangementHandle>
  onPendingChange?: (pending: boolean) => void
  selection?: { stageId: string; courseId: string }
  onCreateCourse?: (stageId: string) => void
  enableEdit?: () => void
  onEditSharedChapter?: (target: { courseId: string; chapterId: string }) => void
  onEditChapter?: (target: { courseId: string; chapterId: string; version: number }) => void
}



function stageName(stage: Stage) {
  return stage.level
}

function versionOption(version: CourseVersion) {
  return { value: version.version, label: 'v' + version.version + ' · ' + version.content.name }
}

function clearPrerequisites(stages: Stage[], removedIds: Set<string>) {
  return stages.map((stage) => ({ ...stage, courses: stage.courses.map((ref) =>
    ref.prerequisite_id !== null && removedIds.has(ref.prerequisite_id) ? { ...ref, prerequisite_id: null } : ref) }))
}

/** 按阶段展示固定版本的课程；共享课程直接展示数据库内容。 */
export default function RouteArrangement({ content, courses, edit: editRoute, disabled, readOnly = false, shared = false, ref, onPendingChange, selection, onCreateCourse, enableEdit, onEditChapter, onEditSharedChapter }: ArrangementProps) {
  const [stageId, setStageId] = useState<string | null>(selection?.stageId ?? null)
  const [courseId, setCourseId] = useState<string | null>(selection?.courseId ?? null)
  const [versionsOpen, setVersionsOpen] = useState(false)
  const [addingTo, setAddingTo] = useState<string | null>(null)
  const [pendingFields, setPendingFields] = useState<ArrangementFields | null>(null)
  const [showFieldError, setShowFieldError] = useState(false)
  const [guardAction, setGuardAction] = useState<GuardAction | null>(null)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const edit = readOnly ? undefined : editRoute
  const { stages } = content
  const stage = stages.find((item) => item.stage_id === stageId) ?? stages[0]
  const addStageIndex = stages.findIndex((item) => item.stage_id === addingTo)
  const addTarget = stages[addStageIndex]
  const selected = stage?.courses.find((item) => item.course_id === courseId) ?? stage?.courses[0]
  const selectedIndex = stage && selected ? stage.courses.indexOf(selected) : -1
  const catalog = new Map(courses.map((item) => [item.course_id, item]))
  const references = stages.flatMap((item) => item.courses)
  // 共享课程的引用不绑定版本，0 仅用于兼容排课数据结构。
  const pinned = (ref: CourseRef) => ref.version === 0 ? undefined
    : catalog.get(ref.course_id)?.versions.find((version) => version.version === ref.version)
  const courseContent = (ref: CourseRef) => ref.version === 0 ? catalog.get(ref.course_id)?.databaseContent : pinned(ref)?.content
  const displayName = (ref: CourseRef) => courseContent(ref)?.name || catalog.get(ref.course_id)?.draft?.name || ref.course_id
  const selectedVersion = selected ? pinned(selected) : undefined
  const selectedContent = selected ? courseContent(selected) : undefined
  const databaseCourse = selected?.version === 0
  const selectedPrerequisite = selected?.prerequisite_id
    ? references.find((ref) => ref.course_id === selected.prerequisite_id)
    : undefined
  // 发布校验跨阶段比较位置，前置候选与发布校验使用相同的遍历顺序。
  const earlier = references.slice(0, selected ? references.indexOf(selected) : 0)
  const invalidPrerequisite = Boolean(selected?.prerequisite_id != null && !earlier.some((ref) => ref.course_id === selected.prerequisite_id))
  const used = new Set(references.map((ref) => ref.course_id))
  const availableCourses = courses.filter((item) => !used.has(item.course_id) && (shared ? item.databaseStatus === 'active' && !!item.databaseContent
    : item.status !== 'disabled' && item.versions.length > 0))

  const baseFields = stage && selected ? {
    stageId: stage.stage_id, order: String(selectedIndex + 1), prerequisiteId: selected.prerequisite_id,
  } : null
  const fields = pendingFields ?? baseFields
  const pending = Boolean(edit && fields && baseFields && (
    fields.stageId !== baseFields.stageId || fields.order !== baseFields.order || fields.prerequisiteId !== baseFields.prerequisiteId
  ))
  const destination = stages.find((item) => item.stage_id === fields?.stageId)
  const maxOrder = destination && selected ? arrangementCount(destination, selected.course_id) : 0
  const candidates = selected && fields ? prerequisiteOptions(stages, selected.course_id, fields) : []
  const result = selected && fields && pending ? planArrangement(content, selected.course_id, fields) : null
  const issue = result && 'error' in result ? result.error : null
  const invalidSelection = fields?.prerequisiteId != null && !candidates.some((item) => item.course_id === fields.prerequisiteId)
  const deleteTarget = references.find((item) => item.course_id === deleteId)
  const deleteDependents = deleteTarget ? references.filter((item) => item !== deleteTarget && item.prerequisite_id === deleteId) : []
  const courseName = (id: string) => {
    const item = references.find((item) => item.course_id === id)
    return item ? displayName(item) : '课程不存在'
  }
  const issueText = issue === 'stage' ? '请选择有效的阶段。'
    : issue === 'order' ? '请输入 1 到 ' + maxOrder + ' 之间的整数。'
    : issue === 'prerequisite' ? '前置课程必须排在当前课程之前。'
    : result && 'ids' in result ? '此位置会使以下课程的前置关系失效：' + result.ids.map(courseName).join('、') + '。请调整顺序。'
    : null

  function guard(next: GuardAction) {
    if (pending) setGuardAction(() => next)
    else {
      if (pendingFields) clearPending()
      next(keepArrangement)
    }
  }

  useImperativeHandle(ref, () => ({ guard }))
  useLayoutEffect(() => { onPendingChange?.(pending) }, [onPendingChange, pending])
  useLayoutEffect(() => () => { onPendingChange?.(false) }, [onPendingChange])

  function clearPending() {
    setPendingFields(null)
    setShowFieldError(false)
  }

  function changeFields(next: ArrangementFields) {
    setPendingFields(next)
    setShowFieldError(false)
  }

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

  function updateStage(transform: (item: Stage) => Stage) {
    if (!stage) return
    edit?.((value) => ({ ...value, stages: value.stages.map((item) => item.stage_id === stage.stage_id ? transform(item) : item) }))
  }

  function updateReference(transform: (ref: CourseRef) => CourseRef) {
    if (!selected) return
    updateStage((item) => ({ ...item, courses: item.courses.map((ref) => ref.course_id === selected.course_id ? transform(ref) : ref) }))
  }

  function addStage() {
    const level = STAGE_LEVELS.find((value) => !stages.some((item) => item.level === value))
    if (!level) return
    const stage_id = crypto.randomUUID()
    edit?.((value) => ({ ...value, stages: [...value.stages, { stage_id, level, courses: [] }].sort((a, b) => STAGE_LEVELS.indexOf(a.level) - STAGE_LEVELS.indexOf(b.level)) }))
    setStageId(stage_id)
    setCourseId(null)
  }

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

  function removeCourse(id: string) {
    const removedIds = new Set([id])
    edit?.((value) => ({ ...value, stages: clearPrerequisites(value.stages.map((item) => ({
      ...item, courses: item.courses.filter((ref) => ref.course_id !== id),
    })), removedIds) }))
    if (selected?.course_id === id) setCourseId(null)
    setDeleteId(null)
  }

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
          options={STAGE_LEVELS.filter((level) => level === stage.level || !stages.some((item) => item.level === level)).map((level) => ({ value: level, label: level }))}
          onChange={(level) => guard(() => edit((value) => ({ ...value, stages: value.stages.map((item) => item.stage_id === stage.stage_id ? { ...item, level } : item)
            .sort((a, b) => STAGE_LEVELS.indexOf(a.level) - STAGE_LEVELS.indexOf(b.level)) })))} /></label>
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
        {!selectedContent && <Alert type="error" showIcon title={databaseCourse ? '课程内容不可用' : '引用的课程版本不可用'} />}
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

/** 从可用版本中明确选定引用；课程库草稿不能被引用。 */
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

/** 新版本仅在操作者明确采用后写入当前路线草稿。 */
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

/** 查看课程章节与任务。 */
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
    {shared && <LearningResourcesPanel courseId={courseId} content={content} collapsible />}
  </>
}
