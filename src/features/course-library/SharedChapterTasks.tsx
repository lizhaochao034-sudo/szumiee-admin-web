import { PlusOutlined } from '@ant-design/icons'
import { Alert, Button, Checkbox, Empty, Input, InputNumber, Modal, Space } from 'antd'
import { useId, useRef, useState } from 'react'
import { sharedLearningRepository, type SharedTaskInput } from '../learning-data/sharedCourseRepository'
import type { Chapter, Task } from '../learning-data/types'
import styles from './CourseLibrary.module.css'

type Draft = Omit<SharedTaskInput, 'estimated_minutes'> & { estimated_minutes: number | null }
type Dialog = { mode: 'create'; id: string; draft: Draft } | { mode: 'edit'; task: Task; draft: Draft } | { mode: 'delete'; task: Task }
type Props = { courseId: string; chapter: Chapter; canWrite: boolean; reload?: () => Promise<void> }
const defaultDraft: Draft = { name: '', description: '', estimated_minutes: 30, counts_toward_progress: false }

/** 显示共享任务。每次写入后以课程详情回读结果更新列表。 */
export default function SharedChapterTasks({ courseId, chapter, canWrite, reload }: Props) {
  const id = useId()
  const [dialog, setDialog] = useState<Dialog>()
  const [busy, setBusy] = useState(false)
  const [needsReadback, setNeedsReadback] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const lock = useRef(false)
  const deleting = dialog?.mode === 'delete'
  const draft = dialog && dialog.mode !== 'delete' ? dialog.draft : undefined

  function open(next: Dialog) {
    setError('')
    setSuccess('')
    setDialog(next)
  }

  function change(values: Partial<Draft>) {
    if (!dialog || dialog.mode === 'delete') return
    setDialog({ ...dialog, draft: { ...dialog.draft, ...values } })
  }

  async function submit() {
    if (!dialog || !reload || lock.current || (!canWrite && !needsReadback)) return
    lock.current = true
    setBusy(true)
    setError('')
    let written = needsReadback
    try {
      if (!written) {
        if (dialog.mode === 'delete') {
          if (!dialog.task.revision) throw new Error('无法获取任务版本，请刷新课程。')
          await sharedLearningRepository.writeTask(courseId, chapter.chapter_id, {
            method: 'DELETE', taskId: dialog.task.task_id, payload: { expected_revision: dialog.task.revision },
          })
        } else {
          const { name, description, estimated_minutes, counts_toward_progress } = dialog.draft
          if (!name.trim()) throw new Error('请输入任务名称。')
          if (!estimated_minutes || estimated_minutes < 30 || estimated_minutes % 30 !== 0) throw new Error('预计用时须为 30 分钟的正整数倍。')
          const fields = { name: name.trim(), description: description.trim(), estimated_minutes, counts_toward_progress }
          if (dialog.mode === 'create') {
            await sharedLearningRepository.writeTask(courseId, chapter.chapter_id, {
              method: 'POST', payload: { ...fields, task_id: dialog.id },
            })
          } else {
            if (!dialog.task.revision) throw new Error('无法获取任务版本，请刷新课程。')
            await sharedLearningRepository.writeTask(courseId, chapter.chapter_id, {
              method: 'PUT', taskId: dialog.task.task_id, payload: { ...fields, expected_revision: dialog.task.revision },
            })
          }
        }
        written = true
      }
      await reload()
      setNeedsReadback(false)
      setDialog(undefined)
      setSuccess(deleting ? '任务已删除。' : '任务已保存。')
    } catch (failure) {
      // 已确认写入时只重试读取，避免重复提交或使用失效版本。
      setNeedsReadback(written)
      setError(written ? '任务已写入，暂时无法读取最新列表。请重试读取。' : failure instanceof Error ? failure.message : '任务操作失败，请稍后重试。')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return <section className={styles.taskPanel} aria-labelledby={id}>
    <div className={styles.taskPanelHeading}>
      <h3 id={id}>本章任务 <small className={styles.note}>共 {chapter.tasks.length} 项</small></h3>
      {canWrite && <Button color="primary" variant="filled" icon={<PlusOutlined />} autoInsertSpace={false}
        onClick={() => open({ mode: 'create', id: crypto.randomUUID(), draft: defaultDraft })}>新增任务</Button>}
    </div>
    {success && <Alert type="success" showIcon title={success} closable onClose={() => setSuccess('')} />}
    {chapter.tasks.length ? <ul className={styles.chapterList}>
      {chapter.tasks.map((task) => <li key={task.task_id} data-task-id={task.task_id} className={styles.sharedTaskRow}>
        <span className={styles.number}>{task.no}</span>
        <div className={styles.sharedTaskDetails}>
          <strong>{task.name || '未命名任务'}</strong>
          {task.description && <p className={styles.description}>{task.description}</p>}
          <div className={styles.taskLabel}>
            <small className={styles.note}>{task.estimated_minutes > 0 ? '预计用时：' + task.estimated_minutes + ' 分钟' : '预计用时未设置'}</small>
            <small className={styles.note}>{task.counts_toward_progress ? '计入学习进度' : '不计入学习进度'}</small>
          </div>
        </div>
        {canWrite && <Space size={4} className={styles.sharedTaskActions}>
          <Button size="small" type="link" autoInsertSpace={false} disabled={!task.revision}
            onClick={() => open({ mode: 'edit', task, draft: { name: task.name, description: task.description, estimated_minutes: task.estimated_minutes, counts_toward_progress: task.counts_toward_progress } })}>修改</Button>
          <Button size="small" type="link" danger autoInsertSpace={false} disabled={!task.revision}
            onClick={() => open({ mode: 'delete', task })}>删除</Button>
        </Space>}
      </li>)}
    </ul> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="本章暂无任务" />}
    {dialog && <Modal open title={deleting ? '删除任务' : dialog.mode === 'create' ? '新增任务' : '修改任务'}
      okText={needsReadback ? '重试读取' : deleting ? '确认删除' : '保存'} cancelText="取消" confirmLoading={busy}
      okButtonProps={{ danger: deleting && !needsReadback, disabled: !canWrite && !needsReadback, autoInsertSpace: false }}
      cancelButtonProps={{ disabled: busy || needsReadback, autoInsertSpace: false }} closable={!busy && !needsReadback}
      keyboard={!busy && !needsReadback} mask={{ closable: false }}
      onCancel={() => { if (!lock.current && !needsReadback) setDialog(undefined) }} onOk={() => void submit()}>
      <div className={styles.taskForm}>
        {error && <Alert type="error" showIcon title={error} />}
        {dialog.mode === 'delete' && <p>确定删除任务「{dialog.task.name}」？</p>}
        {draft && <fieldset disabled={busy || needsReadback} className={styles.taskFormFields}>
          <label>任务名称<Input aria-label="任务名称" value={draft.name} onChange={(event) => change({ name: event.target.value })} /></label>
          <label>具体要求<Input.TextArea aria-label="具体要求" rows={4} value={draft.description} onChange={(event) => change({ description: event.target.value })} /></label>
          <label>预计用时（分钟）<InputNumber aria-label="预计用时（分钟）" min={30} step={30}
            value={draft.estimated_minutes} onChange={(value) => change({ estimated_minutes: value })} /></label>
          <Checkbox checked={draft.counts_toward_progress} onChange={(event) => change({ counts_toward_progress: event.target.checked })}>计入学习进度</Checkbox>
        </fieldset>}
      </div>
    </Modal>}
  </section>
}
