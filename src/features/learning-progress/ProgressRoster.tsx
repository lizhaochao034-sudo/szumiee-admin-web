import { DownloadOutlined, DownOutlined, FilterOutlined, SearchOutlined } from '@ant-design/icons'
import { Alert, Avatar, Button, Checkbox, Input, Modal, Popover, Select, Table, message } from 'antd'
import type { TableColumnsType } from 'antd'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { learningProgressPath } from '../../app/navigation'
import LearningPageHeader from '../../pages/learning/LearningPageHeader'
import { activeLearners, certificationLevels, courseStatistics, listProgressRoster, rosterRoutes, rosterSchools, routeRoster } from './progressRosterData'
import type { CourseEntry, CourseStat } from './progressRosterData'
import type { StudentRosterRow } from './model'
import { listSharedProgressRoster } from './progressApi'
import { isLearningPrototypePreview } from './previewMode'
import styles from './ProgressRoster.module.css'

const fields = {
  school: '学校', grade: '年级', stage: '学习阶段', course: '当前课程', progress: '学习进度', tutor: '负责助教',
}
type Field = keyof typeof fields
const fieldKeys = Object.keys(fields) as Field[]
const progressLabels = { '0': '未开始（0%）', '1': '进行中（大于0%、小于100%）', '100': '已完成（100%）', unknown: '暂无进度' }

function fieldValue(row: StudentRosterRow, field: Field) {
  switch (field) {
    case 'school': return row.school ?? '未填写学校'
    case 'grade': return row.grade ?? '未填写年级'
    case 'stage': return row.stage ?? '未填写阶段'
    case 'course': return row.currentCourse ?? '暂无在学课程'
    case 'tutor': return row.tutor ?? '待分配'
    case 'progress': return row.percent === null ? 'unknown' : row.percent === 0 ? '0' : row.percent === 100 ? '100' : '1'
  }
}
function optionLabel(field: Field, value: string) {
  return field === 'progress' ? progressLabels[value as keyof typeof progressLabels] ?? value : value
}

function FilterHeader({ field, options, selected, onApply }: { field: Field; options: string[]; selected: string[]; onApply: (values: string[]) => void }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [draft, setDraft] = useState<string[]>([])
  const matches = options.filter((value) => optionLabel(field, value).toLowerCase().includes(query.trim().toLowerCase()))
  const apply = () => { onApply(draft); setOpen(false) }
  return <Popover placement="bottomLeft" trigger="click" open={open} onOpenChange={(isOpen) => {
    setOpen(isOpen)
    if (isOpen) { setQuery(''); setDraft(selected) }
  }} content={<div className={styles.filterMenu} role="dialog" aria-label={fields[field] + '筛选'} onKeyDown={(event) => {
    if (event.key === 'Escape') { setOpen(false); document.getElementById('roster-filter-' + field)?.focus() }
  }}>
    <div className={styles.filterTop}><strong>{fields[field]}筛选</strong><Button type="link" size="small" onClick={() => setDraft([])}>清除此项</Button></div>
    <Input size="small" aria-label="搜索筛选选项" placeholder="搜索选项" value={query} onChange={(event) => setQuery(event.target.value)} />
    <div className={styles.filterOptions}>{matches.length ? matches.map((value) => <Checkbox key={value} checked={draft.includes(value)} onChange={({ target }) => {
      setDraft((previous) => target.checked ? [...previous, value] : previous.filter((item) => item !== value))
    }}>{optionLabel(field, value)}</Checkbox>) : <small>没有匹配的选项</small>}</div>
    <div className={styles.filterActions}><Button size="small" onClick={() => setOpen(false)}>取消</Button><Button type="primary" size="small" onClick={apply}>确定</Button></div>
  </div>}>
    <button id={'roster-filter-' + field} className={styles.filterTrigger} data-active={selected.length > 0} type="button" aria-label={fields[field] + '筛选'} aria-expanded={open}>{fields[field]} <FilterOutlined /></button>
  </Popover>
}

const countLabels = ['应学', '在学', '已学完']
const stages = ['初阶', '中阶'] as const
const ratioText = (ratio: number | null) => ratio === null ? '—' : ratio + '%'

function Track({ value, label }: { value: number | null; label: string }) {
  return <span className={styles.track} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value ?? undefined} aria-valuetext={value === null ? '暂无进度' : undefined}>
    <span style={{ width: (value ?? 0) + '%' }} />
  </span>
}

function CourseTile({ stat, onAudit }: { stat: CourseStat; onAudit?: () => void }) {
  const counts = [stat.due.length, stat.learning.length, stat.completed.length]
  if (!onAudit) return <article className={styles.previewCourse}>
    <div className={styles.previewTitle}><span>{stat.name}</span><strong>{ratioText(stat.ratio)}</strong></div>
    <div className={styles.previewStats}>{countLabels.map((label, i) => <span key={label}>{label} <b>{counts[i]}</b> 人</span>)}</div>
    <Track value={stat.ratio} label={stat.name + '完成比例'} />
  </article>
  return <article className={styles.course}>
    <h4>{stat.name}</h4>
    <dl>{countLabels.map((label, i) => <div key={label}><dt>{label}</dt><dd>{counts[i]}<small>人</small></dd></div>)}</dl>
    <div className={styles.rate}><span>完成比例</span><Track value={stat.ratio} label={stat.name + '完成比例'} /><strong>{ratioText(stat.ratio)}</strong></div>
    {!!stat.unknown.length && <small className={styles.unknown}>{stat.unknown.length}人进度待核对</small>}
    <Button className={styles.auditLink} type="link" onClick={onAudit}>核对人数与名单</Button>
  </article>
}

function AuditContents({ stat }: { stat: CourseStat }) {
  const categories: [string, CourseEntry[]][] = [
    ['应学', stat.due], ['在学', stat.learning], ['已学完', stat.completed], ['未开始／无记录', stat.notStarted],
    ['进度待核对', stat.unknown], ['范围内退出培训历史（不计分母）', stat.history],
  ]
  return <div className={styles.audit}>
    <h2>{stat.stage} · {stat.name}</h2>
    <p>完成比例：{stat.ratio === null ? '无分母，不计算' : stat.completed.length + ' ÷ ' + stat.due.length + ' = ' + ratioText(stat.ratio)}。按人员稳定ID去重，认证或助教确认不计入进度。</p>
    {categories.map(([label, entries]) => <section key={label}><h3>{label} · {entries.length} 人</h3>
      {entries.length ? <ul>{entries.map(({ learner, percent }) => <li key={learner.id}>{learner.name} · {learner.account} <small>{learner.id} · {percent === null ? '进度待核对' : percent + '%'}</small></li>)}</ul> : <p>暂无人员</p>}
    </section>)}
  </div>
}

const description = '路线筛选适用于成员概况、课程统计、学习名单及集体导出。名单按关联阶段或已发布路线的适用范围纳入，同一学员可能出现在多条路线。搜索与表头筛选（含学习阶段）作用于名单，统计院校作用于课程统计。'

type RosterLoad = { mode: 'demo'; data: Awaited<ReturnType<typeof listProgressRoster>> }
  | { mode: 'shared'; rows: StudentRosterRow[] }
  | { mode: 'error'; forbidden: boolean }

/** 展示真实学习名单，原型预览使用单独的演示名单和统计。 */
export default function ProgressRoster() {
  const [params, setParams] = useSearchParams()
  const [demo] = useState(isLearningPrototypePreview)
  const [load, setLoad] = useState<RosterLoad>()
  const [attempt, setAttempt] = useState(0)
  const [open, setOpen] = useState(false)
  const [audit, setAudit] = useState<CourseStat>()
  const [exportOpen, setExportOpen] = useState(false)
  const [messageApi, messageHolder] = message.useMessage()
  useEffect(() => {
    const controller = new AbortController()
    const request: Promise<RosterLoad> = demo
      ? listProgressRoster(controller.signal).then((data) => ({ mode: 'demo', data }))
      : listSharedProgressRoster(controller.signal).then((rows) => ({ mode: 'shared', rows }))
    void request.then((result) => {
      if (!controller.signal.aborted) setLoad(result)
    }, (error: unknown) => {
      if (!controller.signal.aborted) setLoad({ mode: 'error', forbidden: error instanceof Response && error.status === 403 })
    })
    return () => controller.abort()
  }, [attempt, demo])

  const setParam = (key: string, value: string | string[]) => setParams((current) => {
    const next = new URLSearchParams(current)
    next.delete(key)
    for (const item of typeof value === 'string' ? [value] : value) if (item) next.append(key, item)
    return next
  }, { replace: true })
  const demoRows = load?.mode === 'demo' ? load.data.rows : []
  const sharedRows = load?.mode === 'shared' ? load.rows : []
  const sharedRoutes = [...new Map(sharedRows.flatMap(({ routeId, route, routePublished }) => routeId && route
    ? [[routeId, { id: routeId, name: route, published: routePublished }] as const] : [])).values()]
  const routes = demo ? rosterRoutes : sharedRoutes
  const route = routes.find(({ id }) => id === params.get('route'))
  const demoRoute = demo ? rosterRoutes.find(({ id }) => id === route?.id) : undefined
  const school = params.get('statsSchool') ?? ''
  const query = params.get('q') ?? ''
  const filters = fieldKeys.map((field) => ({ field, values: params.getAll(field) }))
  const canClear = Boolean(query || filters.some(({ values }) => values.length))
  const clear = () => setParams((current) => {
    const next = new URLSearchParams(current)
    for (const key of ['q', ...fieldKeys]) next.delete(key)
    return next
  }, { replace: true })

  const roster = demo ? routeRoster(demoRows, demoRoute?.id ?? '') : sharedRows.filter((row) => !route || row.routeId === route.id)
  const visible = roster.filter((row) => (row.name + ' ' + row.account).toLowerCase().includes(query.trim().toLowerCase()) &&
    filters.every(({ field, values }) => !values.length || values.includes(fieldValue(row, field))))
  const stats = demo ? courseStatistics(demoRows, demoRoute?.id ?? '', school) : []
  const allLearners = demo ? activeLearners(demoRows, demoRoute?.id ?? '') : []
  const associationCount = allLearners.filter(({ organisation, school }) => organisation === 'association' && school === '深圳大学').length
  const campCount = allLearners.filter(({ organisation }) => organisation === 'camp').length
  const initial = stats.filter(({ stage }) => stage === '初阶')
  const preview = initial.slice(0, 4)
  const columns: TableColumnsType<StudentRosterRow> = [
    { key: 'name', title: '姓名／账号', width: '18%', render: (_, row) => <div className={styles.identity}>
      <Avatar size={32} src={row.avatarUrl}>{row.name.slice(-2)}</Avatar><span><strong>{row.name}</strong><small>{row.account || '暂无账号'}</small></span>
    </div> },
    ...filters.map(({ field, values }, i) => {
      const defaults = field === 'progress' ? ['0', '1', '100'] : field === 'tutor' ? ['待分配'] : []
      const options = [...new Set([...roster.map((row) => fieldValue(row, field)), ...defaults, ...values])]
        .sort((a, b) => optionLabel(field, a).localeCompare(optionLabel(field, b), 'zh-CN'))
      return { key: field, width: [12, 9, 10, 17, 13, 11][i] + '%', title: <FilterHeader field={field} options={options} selected={values} onApply={(next) => setParam(field, next)} />,
        render: (_: unknown, row: StudentRosterRow) => field === 'progress'
          ? <div className={styles.rowProgress}><Track value={row.percent} label={row.name + '学习进度'} /><small>{ratioText(row.percent)}</small></div>
          : field === 'stage' ? <span className={styles.stageTag}>{fieldValue(row, field)}</span> : fieldValue(row, field) }
    }),
    { key: 'actions', title: '操作', width: '10%', render: (_, row) => <Link to={{ pathname: learningProgressPath + '/students/' + encodeURIComponent(row.id), search: params.toString() }}>查看详情<span className={styles.srOnly}> {row.name}</span></Link> },
  ]
  const routeSelect = <div className={styles.route}><span>学习路线</span><Select aria-label="学习路线" size="small" value={route?.id ?? ''} onChange={(value) => setParam('route', value)} options={[
    { value: '', label: '全部路线' }, ...routes.map(({ id, name, published }) => ({ value: id, label: name + (published === false ? '（未发布）' : '') })),
  ]} /></div>
  return <section className={styles.page}>
    {messageHolder}
    <LearningPageHeader title="学习情况" eyebrow="LEARNING INSIGHTS" description="从整体到个人，了解每一段学习进程" actions={
      <Button type="primary" icon={<DownloadOutlined />} disabled={load?.mode !== 'demo'} title={demo ? undefined : '集体导出尚未开放'} onClick={demo ? () => setExportOpen(true) : undefined}>集体导出</Button>
    } />
    {demo ? <div className={styles.summary} data-expanded={open}>
      <section className={styles.overview} aria-label="成员概况">
        <h2>成员概况</h2>
        <div className={styles.total}><span>一共在学</span><strong>{allLearners.length}<small>人</small></strong></div>
        <div className={styles.subtotal}><span>深大协会在学</span><b>{associationCount}<small>人</small></b></div>
        <div className={styles.subtotal}><span>卓工训练营在学</span><b>{campCount}<small>人</small></b></div>
        <p>按所选路线已发布课程的实际在学人员去重，0%／100%及退出培训不计在学。</p>
      </section>
      <section className={styles.courseCard} aria-label="课程完成情况">
        {routeSelect}
        <div className={styles.courseHeader}>
          <div><h2>课程完成情况 <span>{stats.length}门课程</span></h2><p>{preview.length ? '初阶课程概览 · 展示 ' + preview.length + ' / ' + initial.length + ' 门，展开查看完整路线' : '展开查看完整路线与课程详情'}</p></div>
          <button className={styles.fold} type="button" aria-expanded={open} aria-controls="roster-course-panel" onClick={() => setOpen(!open)}>{open ? '收起详情' : '展开详情'} <DownOutlined /></button>
        </div>
        {!open && <div className={styles.preview} aria-label="初阶课程概览">{preview.length ? preview.map((stat) => <CourseTile key={stat.id} stat={stat} />) : <div className={styles.previewEmpty}>{stats.length ? '当前路线暂无初阶课程，展开查看其他阶段。' : '暂无已发布课程，发布路线后即可查看概览。'}</div>}</div>}
        <div className={styles.courseContent} id="roster-course-panel" hidden={!open}>
          <div className={styles.statsSchool}><span>统计院校</span><Select aria-label="统计院校" size="small" value={school} onChange={(value) => setParam('statsSchool', value)} options={[
            { value: '', label: '全部院校' }, ...rosterSchools.map((value) => ({ value, label: value })),
          ]} /></div>
          {stats.length ? stages.map((stage) => {
            const courses = stats.filter((stat) => stat.stage === stage)
            return courses.length > 0 && <section className={styles.courseStage} data-stage={stage} key={stage}>
              <div className={styles.stageHeading}><h3>{stage}课程</h3><span>{courses.length}门课程</span></div>
              <div className={styles.courseGrid}>{courses.map((stat) => <CourseTile stat={stat} key={stat.id} onAudit={() => setAudit(stat)} />)}</div>
            </section>
          }) : <p className={styles.courseEmpty}>{route ? '该路线暂无已发布课程。' : '暂无已发布路线，请先在学习路线中发布。'}</p>}
          <p className={styles.scopeNote}>应学为当前在训且已发布路线要求该课程的人员；在学为进度大于0%、小于100%，已学完为100%。0应学时不计算比例。路线筛选适用于整页；统计院校仅影响课程完成情况。</p>
          <p className={styles.pageHint}>{description}</p>
        </div>
      </section>
    </div> : <div className={styles.summary} data-source="shared">
      <section className={styles.overview} aria-label="成员概况"><h2>成员概况</h2><p>正式统计暂未开放</p></section>
      <section className={styles.courseCard} aria-label="课程完成情况">
        {routeSelect}
        <div className={styles.courseHeader}><div><h2>课程完成情况</h2><p>正式统计暂未开放。路线筛选作用于学习名单。</p></div></div>
      </section>
    </div>}
    {load?.mode === 'error' ? <Alert type="error" title={load.forbidden ? '无权查看学习名单' : '名单加载失败'} action={!load.forbidden && <Button onClick={() => { setLoad(undefined); setAttempt((value) => value + 1) }}>重试</Button>} /> : <section className={styles.list} aria-label="学习名单">
      <div className={styles.toolbar}>
        <Input className={styles.search} prefix={<SearchOutlined />} placeholder="搜索姓名、账号" aria-label="搜索学员" value={query} onChange={(event) => setParam('q', event.target.value)} />
        <div className={styles.toolbarRight}><span role="status">筛选结果 <strong>{visible.length}</strong> 人</span><Button size="small" disabled={!canClear} onClick={clear}>清空筛选</Button></div>
      </div>
      {filters.some(({ values }) => values.length) && <div className={styles.chips}>{filters.flatMap(({ field, values }) => values.map((value) => <button key={field + '|' + value} type="button" aria-label={'移除' + fields[field] + optionLabel(field, value) + '筛选'} onClick={() => setParam(field, values.filter((item) => item !== value))}>{fields[field]}：{optionLabel(field, value)} <span aria-hidden="true">×</span></button>))}</div>}
      <Table className={styles.table} tableLayout="fixed" columns={columns} dataSource={visible} rowKey="id" loading={!load} pagination={false} scroll={{ x: 720 }} locale={{ emptyText: <div className={styles.listEmpty}>
        <h3>{load ? '没有符合条件的学员' : '正在加载名单'}</h3>{load && <><p>可调整搜索文字或表头筛选条件。</p><Button size="small" onClick={clear} disabled={!canClear}>清空筛选</Button></>}
      </div> }} />
      <footer className={styles.footer}><span>{roster.length} 位学员{demo && ' · 含历史记录'}</span>{demo && <span>个人导出在学习详情页中</span>}</footer>
    </section>}
    {load?.mode === 'demo' && load.data.demos.length > 0 && <nav className={styles.demoLinks} aria-label="演示学员详情">
      <span>演示学员详情</span>
      {load.data.demos.map(({ name, id }) => <Link key={id} to={{ pathname: learningProgressPath + '/students/' + encodeURIComponent(id), search: params.toString() }}>{name}</Link>)}
    </nav>}
    {demo && <><Modal open={Boolean(audit)} title="核对课程统计" width={720} onCancel={() => setAudit(undefined)} footer={<Button onClick={() => setAudit(undefined)}>关闭</Button>}>
      {audit && <AuditContents stat={audit} />}
    </Modal>
    <Modal open={exportOpen} title="集体学习情况导出" width={780} onCancel={() => setExportOpen(false)} footer={[
      <Button key="close" onClick={() => setExportOpen(false)}>关闭</Button>,
      <Button key="preview" icon={<DownloadOutlined />} type="primary" onClick={() => { setExportOpen(false); void messageApi.success('导出成功状态示意，未生成或下载业务文件') }}>预览导出反馈</Button>,
    ]}>
      <div className={styles.exportReview}>
        <Alert showIcon icon={<DownloadOutlined />} title={'学习路线：' + (route?.name ?? '全部路线') + ' · ' + allLearners.length + ' 人在学'} />
        <p>路线名单 {roster.length} 人（含历史记录），列表筛选命中 {visible.length} 人。</p>
        <h3>课程完成统计 · {school || '全部院校'}</h3>
        {stats.length ? <div className={styles.exportTable}><table><thead><tr>{['路线', '阶段', '课程', ...countLabels, '完成比例'].map((label) => <th key={label}>{label}</th>)}</tr></thead>
          <tbody>{stats.map((stat) => <tr key={stat.id}><td>{rosterRoutes.find(({ id }) => id === stat.routeId)?.name}</td><td>{stat.stage}</td><td>{stat.name}</td><td>{stat.due.length}</td><td>{stat.learning.length}</td><td>{stat.completed.length}</td><td>{ratioText(stat.ratio)}</td></tr>)}</tbody>
        </table></div> : <p>当前路线范围暂无已发布课程。</p>}
        <h3>路线名单工程师认证人数</h3>
        <p>{certificationLevels.map((level) => level + ' ' + roster.filter(({ engineerLevel }) => engineerLevel?.includes(level)).length + ' 人').join(' · ')}</p>
        <p>表头条件作用于名单，课程按当前统计院校汇总。此处仅核对集体导出范围，不生成文件。</p>
      </div>
    </Modal></>}
  </section>
}
