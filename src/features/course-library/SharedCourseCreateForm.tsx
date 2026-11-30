import { ArrowDownOutlined, ArrowUpOutlined, DeleteOutlined, PlusOutlined } from '@ant-design/icons'
import { Alert, Button, Form, Input, Modal, Select, Space } from 'antd'
import { useEffect, useRef, useState } from 'react'
import { sharedCourseLevels, sharedCourseLimits, sharedCoursePeriod, sharedLearningRepository, type SharedCourseCreate, type SharedCourseDetail } from '../learning-data/sharedCourseRepository'

type FormValues = Omit<SharedCourseCreate, 'period'>

/** 新增共享课程及章节目录，校验失败时保留表单供管理员修正。 */
export default function SharedCourseCreateForm({ onCancel, onCreated }: {
  onCancel: () => void
  onCreated: (course: SharedCourseDetail) => void
}) {
  const [form] = Form.useForm<FormValues>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const submitting = useRef(false)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  async function save(values: FormValues) {
    // 回车和点击可能在同一次渲染前同时触发，提交锁必须立即生效。
    if (submitting.current) return
    submitting.current = true
    setSaving(true)
    setError('')
    try {
      const course = await sharedLearningRepository.createCourse({
        name: values.name.trim(),
        description: values.description?.trim() || null,
        level: values.level,
        period: sharedCoursePeriod,
        chapters: values.chapters.map(({ name }) => ({ name: name.trim() })),
      })
      if (mounted.current) onCreated(course)
    } catch (issue) {
      if (mounted.current) setError(issue instanceof Error ? issue.message : '共享课程保存失败。')
    } finally {
      submitting.current = false
      if (mounted.current) setSaving(false)
    }
  }

  return <Modal title="新增课程" open okText="创建课程" cancelText="取消" width={680}
    confirmLoading={saving} cancelButtonProps={{ disabled: saving }}
    closable={!saving} keyboard={!saving} mask={{ closable: false }}
    onOk={() => form.submit()} onCancel={() => { if (!submitting.current) onCancel() }}>
    {error && <Alert showIcon type="error" title={error} style={{ marginBottom: 16 }} />}
    <Form<FormValues> name="shared-course-create" form={form} layout="vertical" disabled={saving} initialValues={{ chapters: [] }} onFinish={save}>
      <Form.Item label="课程名称" name="name" rules={[{ required: true, whitespace: true, message: '请输入课程名称。' }]}>
        <Input maxLength={sharedCourseLimits.name} autoFocus />
      </Form.Item>
      <Form.Item label="课程等级" name="level" rules={[{ required: true, message: '请选择课程等级。' }]}>
        <Select placeholder="选择等级" options={sharedCourseLevels.map((value) => ({ value }))} />
      </Form.Item>
      <Form.Item label="适用期次"><span>{sharedCoursePeriod}</span></Form.Item>
      <Form.Item label="课程简介" name="description">
        <Input.TextArea rows={3} maxLength={sharedCourseLimits.description} showCount />
      </Form.Item>
      <Form.List name="chapters">
        {(fields, { add, remove, move }) => <>
          <Space style={{ marginBottom: 12 }}>
            <strong>章节目录</strong>
            <Button icon={<PlusOutlined />} disabled={saving || fields.length >= sharedCourseLimits.chapters} onClick={() => add({ name: '' })}>新增章节</Button>
          </Space>
          {fields.map(({ key, name }, index) => <Space key={key} align="start" wrap>
            <Form.Item label={'第 ' + (index + 1) + ' 章'} name={[name, 'name']}
              rules={[{ required: true, whitespace: true, message: '请输入章节名称。' }]}>
              <Input maxLength={sharedCourseLimits.name} placeholder="章节名称" />
            </Form.Item>
            <Space style={{ marginTop: 30 }}>
              <Button aria-label={'上移第 ' + (index + 1) + ' 章'} icon={<ArrowUpOutlined />} disabled={saving || index === 0} onClick={() => move(index, index - 1)} />
              <Button aria-label={'下移第 ' + (index + 1) + ' 章'} icon={<ArrowDownOutlined />} disabled={saving || index === fields.length - 1} onClick={() => move(index, index + 1)} />
              <Button aria-label={'移除第 ' + (index + 1) + ' 章'} icon={<DeleteOutlined />} disabled={saving} onClick={() => remove(index)} />
            </Space>
          </Space>)}
        </>}
      </Form.List>
    </Form>
  </Modal>
}
