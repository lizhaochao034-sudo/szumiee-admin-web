// 群体学习情况的页内名单。学校和助教使用该课程全体应学账号，名单过滤不修改课卡人数。
import { Alert, App, Button, Empty, Spin } from 'antd';
import { useLayoutEffect, useState, useMemo, type RefObject, type CSSProperties } from 'react';
import { Link } from 'react-router';
import { AdminColumnFilter } from '../../../shared/AdminColumnFilter';
import { AdminSearchInput } from '../../../shared/AdminSearchInput';
import { AdminModal } from '../../../shared/AdminModal';
import { FilterChips } from '../../../shared/RosterControls';
import { Pagination } from '../../../shared/Pagination';
import { AuditContents } from '../ReleasedCourseAudit';
import { releaseKey } from '../courseAudit';
import type { ReleasedCourse } from '../useReleasedStats';
import type { Insights } from './useInsights';
import { groupRows, groupStatuses, groupView, groupWidths, type GroupRow } from './groupModel';
import { LearningTag } from './Elements';
import { numberText } from './format';
import { useTableBounds } from './useTableBounds';
import styles from '../ProgressRoster.module.css';

type Props = {
    model: Insights;
    course: ReleasedCourse;
    collapse: () => void;
    list: RefObject<HTMLElement | null>;
    origin: {
        initial?: { id: string; index: number } | null;
        remember: (value: { id: string; index: number } | null) => void;
    };
};
function Required({ row }: { row: GroupRow }) {
    const counts = row.required;
    const label = counts?.count
        ? counts.done + '/' + counts.count + '（' + Math.round((100 * counts.done) / counts.count) + '%）'
        : '—';
    const title = counts?.count
        ? undefined
        : '核对接口未提供必做进度' + (row.originalPercent == null ? '' : '，原课程进度 ' + row.originalPercent + '%');
    return (
        <span data-gap="progress" title={title}>
            {label}
        </span>
    );
}

// 必做进度在正式核对响应中尚不可用。保留旧分组入口查看原课程百分比，未绑定版本禁止拼接。
export function GroupList({ model, course, collapse, list, origin }: Props) {
    const { message } = App.useApp();
    const { table } = useTableBounds();
    const { initial: previousOrigin, remember: rememberOrigin } = origin;
    const [showAudit, setShowAudit] = useState(false);
    const result = model.audit.entries.get(releaseKey(course));
    const review = result && 'error' in result ? result.review : undefined;
    const source = review ?? result;
    const data = source && 'data' in source ? source.data : undefined;
    const rows = useMemo(
        () => groupRows(course, source, model.rows, review ? undefined : model.facts),
        [course, source, model.rows, model.facts, review],
    );
    const verified = rows.length > 0 && rows.every((r) => r.verified);
    const view = groupView(rows, model.params);
    const update = (values: Record<string, string | string[]>) => model.update({ groupPage: '', ...values }, false);
    const clear = () => update({ groupQ: '', groupSchool: '', groupTutor: '', groupStatus: '' });
    const chips = (['school', 'tutor'] as const).flatMap((field) => {
        const options = field === 'school' ? view.schoolChoices : view.tutorChoices;
        const values = field === 'school' ? view.schools : view.tutors;
        const key = field === 'school' ? 'groupSchool' : 'groupTutor';
        return values.map((value): [string, string, () => void] => [
            field === 'school' ? '学校' : '负责助教',
            options[value],
            () => update({ [key]: values.filter((x) => x !== value) }),
        ]);
    });
    useLayoutEffect(() => {
        if (!model.ready || !previousOrigin || !list.current) return;
        const saved = previousOrigin;
        const frame = requestAnimationFrame(() => {
            const links = Array.from(list.current?.querySelectorAll<HTMLElement>('[data-group-id]') ?? []);
            const original = links.find((link) => link.dataset['groupId'] === saved.id);
            if (!original) void message.info('原成员已不在该页，已定位到当前名单');
            const next = original ?? links[Math.min(saved.index, links.length - 1)] ?? list.current;
            next?.focus({ preventScroll: true });
            next?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            // 从详情点击返回时焦点没有键盘样式，仍需保证整条操作链接避开右侧助手。
            if (next?.hasAttribute('data-group-id') && table.current) {
                table.current.scrollLeft = table.current.scrollWidth;
            }
            rememberOrigin(null);
        });
        return () => cancelAnimationFrame(frame);
    }, [model.ready, previousOrigin, rememberOrigin, list, message, table]);
    const statuses = view.counts.get('待核对') ? [...groupStatuses, '待核对' as const] : groupStatuses;
    const missing = !course.version_id
        ? '发布版本暂缺，无法读取核对名单'
        : result && 'error' in result
          ? result.error
          : undefined;
    const notice = missing ? (
        <Alert
            type="warning"
            title={review ? missing + '以下为只读核对名单，不计入路线进度。' : missing}
            action={
                !course.version_id || (result && 'error' in result && result.refreshStats) ? (
                    <Button onClick={model.retryStats}>刷新发布统计</Button>
                ) : (
                    <Button onClick={() => model.audit.retry(course)}>重试读取名单</Button>
                )
            }
        />
    ) : !result ? (
        <Spin aria-label="读取课程名单" />
    ) : null;
    const widths = groupWidths(model.rows, course.route_id, course.route_name) as CSSProperties;
    return (
        <section className="li-card li-group-list" ref={list} tabIndex={-1} aria-label="应学名单" style={widths}>
            <div className="li-list-intro">
                <div className="li-card-head admin-controls">
                    <h2>
                        <span className="admin-related-fields">
                            <span>{course.stage}</span>
                            <span>{course.name}</span>
                        </span>{' '}
                        <small>{review ? '核对名单 ' + review.data.expected : '应学 ' + course.expected} 人</small>
                    </h2>
                    <Button onClick={collapse}>收起名单</Button>
                </div>
                <p className="admin-scope-fields">
                    <span>{course.route_name}</span>
                    <span>{model.school || '全部院校'}</span>
                    <span>
                        {verified
                            ? '待汇报、待确认和汇报未通过单独统计。'
                            : '按发布版本核对，未开始含无记录，汇报与必做进度暂缺。'}
                    </span>
                    <button type="button" className="li-text" onClick={() => setShowAudit(true)}>
                        核对人数与名单
                    </button>
                </p>
                <div className="li-status-actions admin-controls" role="group" aria-label="课程状态筛选">
                    <Button
                        type={!view.selected ? 'primary' : 'default'}
                        aria-pressed={!view.selected}
                        onClick={() => update({ groupStatus: '' })}
                    >
                        全部 {data?.expected ?? course.expected}
                    </Button>
                    {statuses.map((status) => {
                        const key =
                            status === '未开始'
                                ? 'not_started'
                                : status === '学习中'
                                  ? 'learning'
                                  : status === '已结课'
                                    ? 'completed'
                                    : status === '待核对'
                                      ? 'unknown'
                                      : undefined;
                        const count =
                            verified || (key && data?.groups[key] != null) ? (view.counts.get(status) ?? 0) : undefined;
                        return (
                            <Button
                                type={view.selected === status ? 'primary' : 'default'}
                                aria-pressed={view.selected === status}
                                key={status}
                                disabled={count == null}
                                title={count == null ? '当前接口暂未提供该状态' : undefined}
                                onClick={() => update({ groupStatus: status })}
                            >
                                {status} {numberText(count)}
                            </Button>
                        );
                    })}
                </div>
            </div>
            <div className="li-toolbar admin-controls">
                <div className="li-query">
                    <AdminSearchInput
                        placeholder="搜索姓名、账号"
                        aria-label="搜索应学名单"
                        value={view.query}
                        maxLength={128}
                        onQuery={(groupQ) => update({ groupQ })}
                    />
                </div>
                <span className="li-result" role="status">
                    筛选结果 <b>{data ? view.visible.length : '—'}</b> 人
                </span>
                <Button disabled={!view.query && !chips.length && !view.selected} onClick={clear}>
                    清空筛选
                </Button>
            </div>
            <FilterChips items={chips} separator="" />
            {!showAudit && notice}
            <div ref={table} className="li-table-wrap" tabIndex={0} role="region" aria-label="应学名单滚动区">
                {data && (
                    <table aria-label="应学名单">
                        <colgroup>
                            {['name', 'school', 'route', 'tutor', 'required', 'status', 'action'].map((name) => (
                                <col key={name} className={'li-group-' + name} />
                            ))}
                        </colgroup>
                        <thead>
                            <tr>
                                <th>姓名／账号</th>
                                <th>
                                    <AdminColumnFilter
                                        label="学校"
                                        options={view.schoolChoices}
                                        selected={view.schools}
                                        apply={(groupSchool) => update({ groupSchool })}
                                    />
                                </th>
                                <th>学习路线</th>
                                <th>
                                    <AdminColumnFilter
                                        label="负责助教"
                                        options={view.tutorChoices}
                                        selected={view.tutors}
                                        apply={(groupTutor) => update({ groupTutor })}
                                    />
                                </th>
                                <th>必做进度</th>
                                <th>课程状态</th>
                                <th>操作</th>
                            </tr>
                        </thead>

                        <tbody>
                            {view.current.map((row, index) => (
                                <tr key={row.id}>
                                    <td>
                                        <div className="li-name">
                                            <b>{row.name}</b>
                                            <small data-gap="account">{row.account || '暂无账号'}</small>
                                        </div>
                                    </td>
                                    <td>
                                        <span data-gap="school">{row.school}</span>
                                    </td>
                                    <td>
                                        <span data-gap="route">{row.route}</span>
                                    </td>
                                    <td>
                                        <span data-gap="tutor">{row.tutor}</span>
                                    </td>
                                    <td>
                                        <Required row={row} />
                                    </td>
                                    <td>
                                        <span data-gap="status">
                                            <LearningTag label={row.status} />
                                            {row.method && row.status === '已结课' && (
                                                <small className="li-close-method">{row.method}</small>
                                            )}
                                        </span>
                                    </td>
                                    <td>
                                        <Link
                                            className="li-text"
                                            data-gap="action"
                                            data-group-id={row.id}
                                            aria-label={'查看详情 ' + row.name}
                                            onClick={() => rememberOrigin({ id: row.id, index })}
                                            to={{
                                                pathname: model.path + '/students/' + encodeURIComponent(row.id),
                                                search: model.params.toString(),
                                            }}
                                        >
                                            查看详情
                                        </Link>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
            {data && !view.current.length && (
                <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description={rows.length ? '暂无匹配学员' : '当前课程暂无应学成员'}
                />
            )}
            {data && (
                <footer className="li-paging">
                    共 {view.visible.length} 条
                    <Pagination
                        label="应学名单分页"
                        page={view.page}
                        totalPages={view.pages}
                        onChange={(page) => {
                            update({ groupPage: String(page) });
                            requestAnimationFrame(() => list.current?.scrollIntoView({ block: 'start' }));
                        }}
                    />
                </footer>
            )}
            {showAudit && (
                <AdminModal
                    open
                    title="核对课程统计"
                    width={760}
                    onCancel={() => setShowAudit(false)}
                    footer={<Button onClick={() => setShowAudit(false)}>关闭</Button>}
                >
                    <div className={styles['audit']}>
                        <h2>
                            {course.stage} · {course.name}
                        </h2>
                        <p>
                            {course.route_name} · 统计院校 {model.school || '全部院校'}
                        </p>
                        {notice}
                        {data && <AuditContents data={data} reviewOnly={!!review} />}
                    </div>
                </AdminModal>
            )}
        </section>
    );
}
