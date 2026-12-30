// 按真实列表容器切换组合列、紧凑列与卡片，仅挂载一套可交互内容。
import { FilterOutlined } from '@ant-design/icons';
import { Alert, Button, Checkbox, Empty, Spin } from 'antd';
import { useMemo, useState, type CSSProperties } from 'react';
import { typicalWidth } from '../../learning-data/columnWidths';
import { useTableBounds, type Density } from './useTableBounds';
import { Link } from 'react-router';
import { AdminColumnFilter } from '../../../shared/AdminColumnFilter';
import { AdminSearchInput } from '../../../shared/AdminSearchInput';
import { AdminModal } from '../../../shared/AdminModal';
import { FilterChips } from '../../../shared/RosterControls';
import { Pagination } from '../../../shared/Pagination';
import { fieldKeys, fieldValue, optionLabel, type Field } from '../roster/filters';
import { CountProgress, LearningTag } from './Elements';
import { columnChoices, missingCourse, rosterLabels, type InsightRow } from './rosterModel';
import { type Insights } from './useInsights';

type Props = { model: Insights; exportBatch: () => void; leave: (id: string) => void };

function Identity({ row }: { row: InsightRow }) {
    const member = row.student;
    return (
        <div className="li-name">
            <b>{member.name}</b>
            <small data-gap="account">{member.account || '暂无账号'}</small>
        </div>
    );
}

function Department({ row }: { row: InsightRow }) {
    const member = row.student;
    const departments = [member.department, ...(member.campDepartments ?? [])].filter(Boolean);
    return (
        <div className="li-department" title={[...new Set(departments)].join('、')}>
            <span>{fieldValue(member, 'department')}</span>
            <div data-gap="identity">
                {member.identities?.length ? (
                    [...new Set(member.identities)].map((item) => (
                        <LearningTag key={item} label={optionLabel('identity', item)} identity />
                    ))
                ) : (
                    <span className="li-muted">未记录身份</span>
                )}
            </div>
        </div>
    );
}

function CourseLines({ row, model, compact }: { row: InsightRow; model: Insights; compact: boolean }) {
    const items = row.courses;
    const expanded = model.expanded.includes(row.student.id);
    if (row.student.training === 'withdrawn') return <span className="li-muted">已退出</span>;
    if (!row.student.routeId) return <span className="li-muted">未分配路线</span>;
    if (!items.length) return <span className="li-muted">{row.reason ?? missingCourse}</span>;
    return (
        <div className="li-lines">
            {(expanded ? items : items.slice(0, 2)).map((course, index) => (
                <div className="li-course-line" key={course.id ?? index}>
                    <span>
                        <span data-gap="course">{course.name}</span>
                        {compact && <small>负责助教　{course.tutor || '—'}</small>}
                    </span>
                    <span data-gap="status" title={course.status ? undefined : '接口仅提供当前课程，状态待核对'}>
                        {course.status ? <LearningTag label={course.status} /> : '—'}
                    </span>
                    {!compact && (
                        <span>
                            <span data-gap="tutor">{course.tutor || '—'}</span>
                        </span>
                    )}
                </div>
            ))}
            {items.length > 2 && (
                <button
                    className="li-text"
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => model.toggle(row.student.id)}
                >
                    {expanded ? '收起' : '展开其余 ' + (items.length - 2) + ' 门'}
                </button>
            )}
        </div>
    );
}

// 暂选与已应用条件由公共表头筛选器分开保存。候选来自同一范围的完整集合。
function Filter({ model, field }: { model: Insights; field: Field }) {
    return (
        <AdminColumnFilter
            label={rosterLabels[field]}
            options={columnChoices(model.enriched, model.filters, field)}
            selected={model.filters[field]}
            apply={(items) => model.update({ [field]: items })}
        />
    );
}

function Header({ model, compact }: { model: Insights; compact: boolean }) {
    const filter = (field: Field) => <Filter field={field} model={model} />;
    return (
        <thead>
            <tr>
                <th>
                    <ChoosePage model={model} />
                </th>
                <th>
                    <span className="li-name-head">姓名／账号</span>
                </th>
                <th>
                    <div className="li-double">
                        {filter('department')}
                        {filter('identity')}
                    </div>
                </th>
                <th>{filter('stage')}</th>
                <th>
                    <div className="li-course-line">
                        <div>
                            {filter('course')}
                            {compact && filter('tutor')}
                        </div>
                        <span>状态</span>
                        {!compact && filter('tutor')}
                    </div>
                </th>
                <th>{filter('progress')}</th>
                <th>操作</th>
            </tr>
        </thead>
    );
}

function ChoosePage({ model }: { model: Insights }) {
    const count = model.selected.length;
    return (
        <Checkbox
            aria-label="全选本页"
            checked={!!count && count === model.eligible.length}
            disabled={!model.eligible.length}
            indeterminate={count > 0 && count < model.eligible.length}
            onChange={(e) => model.select(e.target.checked ? model.eligible : [])}
        />
    );
}

function RosterRow({
    row,
    model,
    density,
    leave,
}: Pick<Props, 'model' | 'leave'> & { row: InsightRow; density: Density }) {
    const member = row.student;
    const id = member.id;
    const selected = model.selected.includes(id);
    const canSelect = model.eligible.includes(id);
    const select = (
        <span title={canSelect ? undefined : (row.reason ?? '当前路线缺少完整的核对记录，暂不可勾选')}>
            <Checkbox
                checked={selected}
                aria-label={'选择' + member.name}
                disabled={!canSelect}
                onChange={(e) =>
                    model.select(e.target.checked ? [...model.selected, id] : model.selected.filter((x) => x !== id))
                }
            />
        </span>
    );
    const link = (
        <Link
            className="li-text"
            data-focus={id}
            data-gap="action"
            to={{
                pathname: model.path + '/students/' + encodeURIComponent(id),
                search: model.params.toString(),
            }}
            aria-label={'查看详情 ' + member.name}
            onClick={() => leave(id)}
        >
            查看详情
        </Link>
    );
    const progress = (
        <CountProgress
            count={row.progress}
            label={member.name + '路线进度'}
            title={
                row.progress
                    ? '已学完发布课程数 / 发布课程总数'
                    : '路线进度待核对' +
                      (member.percent == null ? '' : '，名单返回的当前课进度 ' + member.percent + '%')
            }
        />
    );
    const stage = <LearningTag label={member.stage || '—'} />;
    const courses = <CourseLines row={row} model={model} compact={density !== 'full'} />;
    if (density === 'cards')
        return (
            <article className="li-mobile" data-picked={selected}>
                <header>
                    {select}
                    <Identity row={row} />
                    {stage}
                    {link}
                </header>
                <div>
                    <Department row={row} />
                    {progress}
                </div>
                {courses}
            </article>
        );
    return (
        <tr data-picked={selected}>
            <td>{select}</td>
            <td>
                <Identity row={row} />
            </td>
            <td>
                <Department row={row} />
            </td>
            <td>
                <span data-gap="stage">{stage}</span>
            </td>
            <td>{courses}</td>
            <td>{progress}</td>
            <td>{link}</td>
        </tr>
    );
}

function RosterTools({ model, exportBatch, mobile }: Pick<Props, 'model' | 'exportBatch'> & { mobile: boolean }) {
    const [more, setMore] = useState(false);
    const chips = fieldKeys.flatMap((field) =>
        model.filters[field].map((value): [string, string, () => void] => [
            rosterLabels[field],
            optionLabel(field, value),
            () => model.update({ [field]: model.filters[field].filter((x) => x !== value) }),
        ]),
    );
    const filterFields: Field[] = mobile ? fieldKeys : ['school', 'grade'];
    return (
        <>
            <div className="li-toolbar admin-controls">
                <div className="li-query">
                    <AdminSearchInput
                        aria-label="搜索成员"
                        placeholder="搜索姓名、账号"
                        value={model.query}
                        onQuery={(q) => model.update({ q })}
                        maxLength={128}
                    />
                    <Button
                        type="text"
                        icon={<FilterOutlined aria-hidden />}
                        aria-label="更多名单筛选"
                        title={mobile ? '名单筛选' : '学校、年级'}
                        onClick={() => setMore(true)}
                    />
                </div>
                <Checkbox
                    checked={model.include}
                    onChange={(e) => model.update({ include: e.target.checked ? '1' : '' })}
                >
                    含未分配及已退出
                </Checkbox>
                {!!model.selected.length && (
                    <>
                        <span>
                            本页已选 <b>{model.selected.length}</b> 人
                        </span>
                        <Button onClick={exportBatch}>批量导出</Button>
                    </>
                )}
                <span className="li-result" role="status">
                    筛选结果 <b>{model.loaded ? model.visible.length : '—'}</b> 人
                </span>
                <Button disabled={!model.query && !model.include && !chips.length} onClick={model.clear}>
                    清空筛选
                </Button>
            </div>
            <FilterChips items={chips} separator="" />
            {more && (
                <AdminModal
                    open
                    title="名单筛选"
                    onCancel={() => setMore(false)}
                    width={520}
                    footer={<Button onClick={() => setMore(false)}>关闭</Button>}
                >
                    <div className="li-more-filters">
                        {filterFields.map((field) => (
                            <Filter model={model} field={field} key={field} />
                        ))}
                    </div>
                </AdminModal>
            )}
        </>
    );
}

// 只重读未核对成功的课程。版本失效或统计变化时须先更新当前范围，名单本身可继续查看。
function AuditNotice({ model }: { model: Insights }) {
    if (!model.ready) return null;
    const missing = model.courses.filter((c) => !c.version_id).length;
    const failed = [...model.audit.entries.values()].filter((item) => 'error' in item);
    const count = missing + failed.length;
    if (!count) return null;
    const refresh = !!missing || failed.some((item) => item.refreshStats);
    const conflict = failed.find((item) => item.review);
    const reason = conflict
        ? conflict.error + '群体学习进度可查只读名单。'
        : missing
          ? '缺少发布版本'
          : failed[0].error;
    return (
        <Alert
            className="li-audit-notice admin-controls"
            type="warning"
            title={count + ' 门课程未能核对，部分进度与勾选受限。' + reason}
            action={
                refresh ? (
                    <Button onClick={model.retryStats}>刷新发布统计</Button>
                ) : (
                    <Button onClick={() => model.audit.retry()}>重试未核对课程</Button>
                )
            }
        />
    );
}

// 正式名单一次仅渲染本页，变化时保留合法的本页选择。
export function Roster({ model, exportBatch, leave }: Props) {
    const { table, density } = useTableBounds();
    const cards = density === 'cards';
    // 同一批学员共用识别列起点。短课名释放的空间由各列均分，保留状态和筛选按钮宽度。
    const columnWidths = useMemo(() => {
        const rows = model.enriched;
        const names = typicalWidth(
            rows.map(({ student }) => student.name),
            14,
            64,
            110,
        );
        const accounts = typicalWidth(
            rows.map(({ student }) => student.account || ''),
            11,
            64,
            110,
        );
        const courses = rows.flatMap((row) => row.courses.map((course) => course.name));
        const title = courses.length ? typicalWidth(courses, 13, 40, 104) : 104;
        return {
            '--li-name-width': Math.max(names, accounts) + 2 + 'px',
            '--li-course-width': title + 'px',
        } as CSSProperties;
    }, [model.enriched]);
    const items = model.current.map((row) => <RosterRow key={row.student.id} {...{ row, model, density, leave }} />);
    return (
        <section className="li-roster" aria-label="学习情况名单" data-density={density}>
            {model.invalidRoute && (
                <Alert
                    type="info"
                    title={model.routeId ? '原路线已失效，已切换到可查看的路线' : '原路线已失效，当前没有可用路线'}
                />
            )}
            <AuditNotice model={model} />
            <RosterTools model={model} mobile={cards} exportBatch={exportBatch} />
            <div className="li-table-wrap" ref={table} aria-busy={model.loaded && !model.ready}>
                {cards ? (
                    <>
                        <div className="li-choose">
                            <ChoosePage model={model} /> 全选本页
                        </div>
                        {items}
                    </>
                ) : (
                    <table aria-label="学习情况名单" style={columnWidths}>
                        <colgroup>
                            {['check', 'name', 'department', 'stage', 'courses', 'progress', 'action'].map((key) => (
                                <col key={key} className={'li-col-' + key} />
                            ))}
                        </colgroup>
                        <Header model={model} compact={density === 'narrow'} />
                        <tbody>{items}</tbody>
                    </table>
                )}
            </div>
            {!model.load ? (
                <Spin aria-label="加载学习情况名单" />
            ) : 'denied' in model.load ? (
                <Alert
                    type="error"
                    title={model.load.denied ? '无权查看学习情况' : '名单加载失败'}
                    action={model.load.denied ? undefined : <Button onClick={model.retryRoster}>重试</Button>}
                />
            ) : (
                !items.length && (
                    <Empty
                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                        description={!model.rows.length ? '没有符合条件的成员' : '暂无匹配学员'}
                    />
                )
            )}
            <footer className="li-paging">
                共 {model.loaded ? model.visible.length : '—'} 条
                <Pagination
                    label="学习名单分页"
                    page={model.page}
                    totalPages={model.pageCount}
                    onChange={(n) => {
                        model.update({ rosterPage: String(n) }, false);
                        requestAnimationFrame(() => table.current?.parentElement?.scrollIntoView({ block: 'start' }));
                    }}
                />
            </footer>
        </section>
    );
}
