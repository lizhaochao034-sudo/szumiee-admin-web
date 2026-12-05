/**
 * @fileoverview 展示共享课程目录，维护本地搜索、状态筛选、分页与路线引用弹窗。
 *
 * 课程摘要与路线引用由上层页面读取后经 CourseLibrary 传入；筛选和分页都在已加载的摘要上完成，
 * 不额外请求，因此路线引用加载失败只影响“路线引用”列。
 */

import { SearchOutlined } from '@ant-design/icons'
import { Button, Empty, Input, Modal, Pagination, Select, Table, Tag } from 'antd'
import type { TableColumnsType } from 'antd'
import { useRef, useState } from 'react'
import type { SharedCourse } from '../learning-data/sharedCourseRepository'
import type { RouteRecord } from '../learning-data/types'
import { referencingRoutes } from './courseEditorModel'
import styles from './CourseLibrary.module.css'

/** 目录的属性：课程摘要、路线引用及其重试回调、课程选择回调与隐藏标识。 */
type Props = {
  courses: SharedCourse[]
  routes?: RouteRecord[]
  referencesError?: string
  retryReferences: () => void
  onSelectCourse: (id: string) => void
  hidden: boolean
}

/** 目录每页条数，只在本地对已加载的摘要切片。 */
const CATALOG_PAGE_SIZE = 10

/**
 * 把共享课程状态映射为中文标签，未知状态原样展示。
 *
 * 后端状态可能是 active、available、disabled、draft 或后续新增值；未识别的状态不阻断筛选，
 * 直接以原文同时作为标签和筛选项。
 *
 * @param course 共享课程目录条目。
 * @returns 用于展示和筛选的状态文本。
 */
function sharedCourseStatus(course: SharedCourse) {
  const status = course.status.trim()
  switch (status) {
    case 'active':
    case 'available': return '可用'
    case 'disabled': return '已停用'
    case 'draft': return '草稿'
    default: return status || '未提供'
  }
}

/**
 * 管理目录的搜索、状态筛选、分页与路线引用弹窗。
 *
 * 隐藏时返回 null 但保留内部筛选状态；目录刷新使页码越界时把页码钳制到最后一页，
 * 避免停留在空页。
 *
 * @param props 课程、路线引用及其重试回调、课程选择回调和隐藏标识。
 */
export default function SharedCourseCatalog({ courses, routes, referencesError, retryReferences, onSelectCourse, hidden }: Props) {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<string>()
  const [page, setPage] = useState(1)
  const [refsId, setRefsId] = useState<string>()
  const catalog = useRef<HTMLElement>(null)
  // 筛选项取当前目录出现过的状态，避免出现必定为空的选项。
  const statuses = [...new Set(courses.map(sharedCourseStatus))]
  const term = query.trim().toLocaleLowerCase()
  const filtered = courses.filter((course) => (
    (!term || course.name.toLocaleLowerCase().includes(term)) &&
    (!status || status === sharedCourseStatus(course))
  ))
  const pageCount = Math.max(1, Math.ceil(filtered.length / CATALOG_PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  // 目录刷新后钳制页码，后续增加课程时不会跳回之前的越界页。
  if (currentPage !== page) setPage(currentPage)
  const start = (currentPage - 1) * CATALOG_PAGE_SIZE
  const pageCourses = filtered.slice(start, start + CATALOG_PAGE_SIZE)
  const refs = refsId && routes ? referencingRoutes(routes, refsId) : []

  /**
   * 更新课程目录的当前分页。
   * @param next 用户选中的页码。
   */
  function changePage(next: number) {
    if (next === currentPage) return
    setPage(next)
    requestAnimationFrame(() => catalog.current?.scrollIntoView({ block: 'start' }))
  }

  if (hidden) return null

  // 列渲染器根据课程摘要返回名称、节数、状态及操作单元格。路线引用独立加载，缺少数据时显示占位。
  const columns: TableColumnsType<SharedCourse> = [
    { title: '课程名称', render: (_, course) => (
      <button type="button" className={styles.nameButton} onClick={() => onSelectCourse(course.course_id)}>
        {course.name || '未命名课程'}
      </button>
    ) },
    { title: '节数', width: '10%', align: 'center', render: (_, course) => course.chapter_count },
    { title: '内容版本', width: '13%', align: 'center', render: () => '未提供' },
    { title: '状态', width: '13%', align: 'center', render: (_, course) => <Tag className={styles.statusTag}>{sharedCourseStatus(course)}</Tag> },
    { title: '路线引用', width: '13%', align: 'center', render: (_, course) => (
      routes ? <Button onClick={() => setRefsId(course.course_id)}>{referencingRoutes(routes, course.course_id).length} 条路线</Button> : <span>—</span>
    ) },
    { title: '操作', width: '26%', align: 'center', render: (_, course) => (
      <Button size="small" onClick={() => onSelectCourse(course.course_id)}>查看详情</Button>
    ) },
  ]

  return <>
    <section className={styles.filters} aria-label="课程筛选">
      <Input className={styles.searchField} type="search" value={query} prefix={<SearchOutlined />}
        aria-label="搜索课程名称" placeholder="搜索课程名称" onChange={(event) => { setQuery(event.target.value); setPage(1) }} />
      <Select aria-label="课程状态" placeholder="全部状态" allowClear value={status} onChange={(value) => { setStatus(value); setPage(1) }}
        options={statuses.map((value) => ({ value, label: value }))} />
    </section>
    {referencesError ? <p role="status">路线引用加载失败。 <Button onClick={retryReferences}>重试路线引用</Button></p> :
      !routes && <p role="status">正在加载路线引用…</p>}
    <section className={styles.catalog} aria-label="课程目录" ref={catalog}>
      <div tabIndex={0} role="region" aria-label="课程列表" className={styles.tableRegion}>
        <Table rowKey="course_id" size="middle" tableLayout="fixed" columns={columns} dataSource={pageCourses} pagination={false}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={courses.length ? '没有符合条件的课程' : '暂无课程'} /> }} />
      </div>
      <div className={styles.catalogFooter}>
        <p className={styles.catalogNote}>共享课程可查看详情，暂不支持编辑、复制、启停或删除。</p>
        {filtered.length > 0 && <nav className={styles.catalogPagination} aria-label="课程列表分页">
          <Pagination size="small" current={currentPage} pageSize={CATALOG_PAGE_SIZE} total={filtered.length}
            showSizeChanger={false} onChange={changePage} />
          <span className={styles.pageCount} aria-live="polite">{currentPage}/{pageCount}页</span>
        </nav>}
      </div>
    </section>
    <Modal title="路线引用" open={Boolean(refsId)} onCancel={() => setRefsId(undefined)} footer={null} destroyOnHidden>
      {refs.length ? <ul>{refs.map((route) => (
        <li key={route.route_id}>{route.draft?.name || route.published?.name || '未命名路线'}</li>
      ))}</ul> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无路线引用" />}
    </Modal>
  </>
}
