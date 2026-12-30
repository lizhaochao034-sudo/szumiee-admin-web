// 列表只展示当前课程。切换页码、检索或应用筛选后清空本页勾选。
import { ExclamationCircleFilled } from '@ant-design/icons';
import { Alert, App, Button, Checkbox, Spin } from 'antd';
import { type CSSProperties, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTableSpace } from '../../shared/useTableSpace';
import { AdminSearchInput } from '../../shared/AdminSearchInput';
import { AdminColumnFilter } from '../../shared/AdminColumnFilter';
import { AdminEmptyState, AdminShortTag, AdminStatusTag } from '../../shared/AdminDisplay';
import { AdminModal } from '../../shared/AdminModal';
import { useListPosition, useViewMemory } from '../../shared/adminViewSession';
import { useLocalDraft } from '../../shared/AdminDraftScope';
import { useReturnPosition } from '../../shared/useReturnPosition';
import { Pagination } from '../../shared/Pagination';
import {
    setCourseAvailability,
    sharedCourseLevels,
    type CourseAvailability,
    type SharedCourse,
} from '../learning-data/sharedCourseRepository';
import { useCourseFacts } from '../learning-data/useCourseFacts';
import { typicalWidth } from '../learning-data/columnWidths';
import type { RouteRecord } from '../learning-data/types';
import { CourseAffiliation } from './CourseAffiliation';
import { referencingRoutes, routeLabel } from './courseEditorModel';
import './catalog.css';

type Props = {
    courses: SharedCourse[];
    routes?: RouteRecord[];
    referencesError?: string;
    retryReferences: () => void;
    onSelectCourse: (id: string) => void;
    onAvailabilityChanged?: (saved: CourseAvailability[]) => void;
    hidden: boolean;
};
type Filter = 'level' | 'status' | 'route';
const noRoute = 'unassigned';
const routeKey = (row: RouteRecord) => 'route:' + row['route_id'];
type View = { query: string; level: string[]; route: string[]; status: string[]; page: number };
type Intent = { batch: boolean; disable: boolean; rows: SharedCourse[]; skip: number };
const empty: View = { query: '', level: [], route: [], status: [], page: 1 };
const size = 20;
// 旧目录可能包含测试或未定义状态。只允许对明确启用、停用的记录执行启停。
function status(row: SharedCourse) {
    if (row.status === 'active') return '已启用';
    if (row.status === 'disabled') return '已停用';
    return row.status === '测试' ? '测试' : '待核对';
}

function canToggle(row: SharedCourse) {
    return row.status === 'active' || row.status === 'disabled';
}

const choices = (names: readonly string[]) => Object.fromEntries(names.map((name) => [name, name]));
const idOf = (row: SharedCourse) => row.course_id;

// 组合目录摘要、章节统计及路线引用，按筛选结果分页。
export default function SharedCourseCatalog({
    courses,
    routes,
    referencesError,
    retryReferences,
    onSelectCourse,
    onAvailabilityChanged,
    hidden,
}: Props) {
    const { initial, remember } = useViewMemory<View>('courses');
    const [filter, setFilter] = useState<View>({ ...empty, ...initial });
    const [picked, setPicked] = useState<string[]>([]);
    const [intent, setIntent] = useState<Intent>();
    const [busy, setBusy] = useState(false);
    const [failure, setFailure] = useState('');
    const lock = useRef(false);
    const card = useRef<HTMLDivElement>(null);
    const { table } = useTableSpace('--cl-reserve');
    const { message } = App.useApp();
    useLocalDraft(false, busy);
    const { query, status: states, level: levels, route: owners, page } = filter;
    const associations = useMemo(
        () => new Map(courses.map((row) => [row.course_id, routes && referencingRoutes(routes, row.course_id)])),
        [courses, routes],
    );
    // 使用完整目录计算一次，筛选、勾选、翻页和展开引用时保持列位置不变。
    const columnWidths = useMemo(() => {
        const names = courses.map((course) => course.name);
        const owners = [...associations.values()].map((refs) => (refs?.length ? routeLabel(refs[0]) : '未关联路线'));
        return {
            '--cl-title-width': typicalWidth(names, 14, 72, 190) + 'px',
            '--cl-route-width': (routes ? typicalWidth(owners, 13, 94, 190) : 184) + 'px',
        } as CSSProperties;
    }, [associations, courses, routes]);
    const ownerNames: Record<string, string> = {
        ...Object.fromEntries((routes ?? []).map((row) => [routeKey(row), routeLabel(row)])),
        [noRoute]: '未关联路线',
    };
    const matchesOwner = (id: string) => {
        if (!owners.length) return true;
        const refs = associations.get(id);
        if (!refs) return false;
        return refs.length ? refs.some((r) => owners.includes(routeKey(r))) : owners.includes(noRoute);
    };
    const term = query.trim().toLocaleLowerCase();
    const matches = courses.filter(
        (row) =>
            matchesOwner(row.course_id) &&
            row.name.toLocaleLowerCase().includes(term) &&
            (!states.length || states.includes(status(row))),
    );
    const first = (page - 1) * size;
    // 目录接口没有等级与任务数。普通翻页仅读当前页，跨等级筛选才补读所有相关课程。
    const requested = levels.length ? matches : matches.slice(first, first + size);
    const facts = useCourseFacts(
        requested.map(idOf),
        JSON.stringify(requested.map((c) => [c.course_id, c.updated_at])),
    );
    const visibleMatches = levels.length
        ? matches.filter((c) => levels.includes(facts.items[c.course_id]?.level ?? ''))
        : matches;
    const pages = Math.max(1, Math.ceil(visibleMatches.length / size));
    const waiting = !!owners.length && !routes;
    const loading = (!!levels.length && facts.pending) || (waiting && !referencesError);
    const rows = visibleMatches.slice(first, first + size);
    const available = rows.filter(canToggle);
    const selection = available.filter((row) => picked.includes(row.course_id));
    const ids = available.map(idOf);
    const statusOptions = [...new Set(['已启用', '已停用', ...courses.map(status), ...states])];
    const canWrite = Boolean(onAvailabilityChanged);
    const returnTo = useReturnPosition(hidden);
    useListPosition('courses', !hidden && !loading);
    useLayoutEffect(() => remember(filter), [remember, filter]);
    if (page > pages && !waiting && !loading && !facts.error) setFilter({ ...filter, page: pages });
    function move(next: Partial<View>) {
        setFilter({ ...filter, page: 1, ...next });
        setPicked([]);
        if (next.page) requestAnimationFrame(() => card.current?.closest('[data-admin-scroll]')?.scrollTo({ top: 0 }));
    }
    function apply(key: Filter, items: string[]) {
        move({ [key]: items });
    }
    function plan(items: SharedCourse[], disable: boolean, batch = false) {
        const rows = items.filter((c) => c.status === (disable ? 'active' : 'disabled'));
        if (rows.length && canWrite && !lock.current)
            setIntent({ rows, batch, disable, skip: items.length - rows.length });
    }
    // 确认期间目录可能完成后台刷新。不得用未复核过的修订代替原选择。
    const stale = intent?.rows.some(
        (item) =>
            !courses.some(
                (row) =>
                    row.course_id === item.course_id &&
                    row.status === item.status &&
                    row.updated_at === item.updated_at,
            ),
    );
    const blocked = !canWrite
        ? '当前账号已无启停权限，请取消后重新核对。'
        : stale
          ? '所选课程已变化，请取消后重新选择。'
          : '';
    const action = intent?.disable ? '停用' : '启用';
    async function submit() {
        if (!intent || !onAvailabilityChanged || blocked || lock.current) return;
        lock.current = true;
        setBusy(true);
        setFailure('');
        const saved: CourseAvailability[] = [];
        const failed: string[] = [];
        const failedIds = new Set<string>();
        try {
            for (const course of intent.rows) {
                try {
                    saved.push(await setCourseAvailability(course, intent.disable));
                } catch (e) {
                    failedIds.add(course.course_id);
                    failed.push(course.name + '（' + (e instanceof Error ? e.message : '结果未确认') + '）');
                }
            }
            onAvailabilityChanged(saved);
            // 批量操作只留失败项，重试不会带上已跳过或已完成的课程。
            setPicked((old) =>
                intent.batch ? Array.from(failedIds) : old.filter((id) => !saved.some((item) => item.course_id === id)),
            );
            const note =
                '已' + action + ' ' + saved.length + ' 门课程' + (intent.skip ? '，跳过 ' + intent.skip + ' 门' : '');
            if (failed.length) setFailure(note + '，失败 ' + failed.length + ' 门，' + failed.join('、'));
            else void message.success(note);
            setIntent(undefined);
        } finally {
            setBusy(false);
            lock.current = false;
        }
    }
    return (
        <div hidden={hidden} className="cl-card" ref={card}>
            {referencesError && (
                <Alert
                    type="warning"
                    title={referencesError}
                    action={<Button onClick={retryReferences}>重试路线引用</Button>}
                />
            )}
            {facts.error && (
                <Alert
                    type="warning"
                    title="部分课程等级、任务数读取失败，筛选结果可能不全。"
                    action={<Button onClick={facts.retry}>重试</Button>}
                />
            )}
            {failure && <Alert type="error" title={failure} closable onClose={() => setFailure('')} />}
            <div className="cl-search">
                <AdminSearchInput
                    value={query}
                    aria-label="搜索课程名称"
                    placeholder="搜索课程名称"
                    onQuery={(query) => move({ query })}
                />
                {canWrite && !!selection.length && (
                    <>
                        <span>
                            已选 <b>{selection.length}</b> 门
                        </span>
                        <Button
                            disabled={!selection.some((c) => c.status === 'disabled')}
                            onClick={() => plan(selection, false, true)}
                        >
                            批量启用
                        </Button>
                        <Button
                            danger
                            disabled={!selection.some((c) => c.status === 'active')}
                            onClick={() => plan(selection, true, true)}
                        >
                            批量停用
                        </Button>
                    </>
                )}
                <span>
                    筛选结果 <b>{loading || waiting ? '—' : visibleMatches.length}</b> 门
                </span>
                <Button onClick={() => move(empty)}>清空筛选</Button>
            </div>
            {!!(states.length + levels.length + owners.length) && (
                <div className="cl-chips" role="group" aria-label="当前筛选条件">
                    {(['level', 'status', 'route'] as const).flatMap((key) =>
                        filter[key].map((v) => (
                            <button
                                key={key + v}
                                type="button"
                                aria-label={'移除' + (key === 'route' ? (ownerNames[v] ?? '失效路线') : v)}
                                onClick={() =>
                                    apply(
                                        key,
                                        filter[key].filter((x) => x !== v),
                                    )
                                }
                            >
                                <span className="admin-related-fields">
                                    <span>{{ level: '等级', status: '状态', route: '所属路线' }[key]}</span>
                                    <span>{key === 'route' ? (ownerNames[v] ?? '失效路线') : v}</span>
                                    <span aria-hidden>×</span>
                                </span>
                            </button>
                        )),
                    )}
                </div>
            )}
            <div className="cl-grid" ref={table} style={columnWidths}>
                <table aria-label="课程目录">
                    <colgroup>
                        {['pick', 'index', 'name', 'level', 'chapter', 'task', 'state', 'owner', 'action'].map(
                            (col) => (
                                <col key={col} className={'cl-col-' + col} />
                            ),
                        )}
                    </colgroup>
                    <thead>
                        <tr>
                            <th>
                                <Checkbox
                                    aria-label="全选本页课程"
                                    disabled={!canWrite || !ids.length}
                                    checked={!!ids.length && selection.length === ids.length}
                                    indeterminate={!!selection.length && selection.length < ids.length}
                                    onChange={(event) => setPicked(event.target.checked ? ids : [])}
                                />
                            </th>
                            <th>序号</th>
                            <th>课程名称</th>
                            <th>
                                <AdminColumnFilter
                                    label="等级"
                                    options={choices(sharedCourseLevels)}
                                    selected={levels}
                                    apply={(v) => apply('level', v)}
                                />
                            </th>
                            <th>章节</th>
                            <th>任务</th>
                            <th>
                                <AdminColumnFilter
                                    label="状态"
                                    options={choices(statusOptions)}
                                    selected={states}
                                    apply={(v) => apply('status', v)}
                                />
                            </th>
                            <th title="按草稿和已发布快照的实际引用筛选">
                                {routes ? (
                                    <AdminColumnFilter
                                        label="所属路线"
                                        options={ownerNames}
                                        selected={owners}
                                        apply={(v) => apply('route', v)}
                                    />
                                ) : (
                                    '所属路线'
                                )}
                            </th>
                            <th>操作</th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((course, i) => {
                            const id = course.course_id;
                            const fact = facts.items[id];
                            const enabled = course.status === 'active';
                            const supported = canToggle(course);
                            const name = course.name || '未命名课程';
                            const checked = supported && picked.includes(id);
                            const refs = associations.get(id);
                            return (
                                <tr key={id} data-selected={checked}>
                                    <td>
                                        <Checkbox
                                            aria-label={'选择' + name}
                                            disabled={!canWrite || !supported}
                                            checked={checked}
                                            onChange={() =>
                                                setPicked(checked ? picked.filter((v) => v !== id) : [...picked, id])
                                            }
                                        />
                                    </td>
                                    <td>{first + i + 1}</td>
                                    <td>
                                        <button
                                            type="button"
                                            className="cl-title"
                                            onClick={(event) => {
                                                returnTo(event.currentTarget);
                                                onSelectCourse(id);
                                            }}
                                        >
                                            {name}
                                        </button>
                                    </td>
                                    <td>
                                        {fact?.level ? (
                                            <AdminShortTag className="cl-tag">{fact.level}</AdminShortTag>
                                        ) : (
                                            '—'
                                        )}
                                    </td>
                                    <td>
                                        <b>{fact?.chapters ?? course.chapter_count}</b> 章
                                    </td>
                                    <td>
                                        <b>{fact?.tasks ?? '—'}</b> 项
                                    </td>
                                    <td>
                                        {supported ? (
                                            <AdminStatusTag enabled={enabled} />
                                        ) : (
                                            <span title="该状态暂不支持启停或添加到路线">
                                                <AdminShortTag className="cl-pending">{status(course)}</AdminShortTag>
                                            </span>
                                        )}
                                    </td>
                                    <td>
                                        <CourseAffiliation routes={refs} failed={!!referencesError} />
                                    </td>
                                    <td>
                                        {canWrite && supported ? (
                                            <button
                                                type="button"
                                                className="cl-switch"
                                                data-admin-inline=""
                                                data-admin-remove={enabled}
                                                onClick={() => plan([course], enabled)}
                                            >
                                                {enabled ? '停用' : '启用'}
                                            </button>
                                        ) : (
                                            '—'
                                        )}
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
            {!rows.length &&
                !(waiting && referencesError) &&
                (loading ? <Spin /> : <AdminEmptyState label="课程" filtered />)}
            <div className="cl-paging">
                <span>共 {loading || waiting ? '—' : visibleMatches.length} 条</span>
                <Pagination page={page} totalPages={pages} disabled={loading} onChange={(page) => move({ page })} />
            </div>
            <AdminModal
                open={!!intent}
                destroyOnHidden
                width={416}
                className="cl-availability"
                title={
                    <span className="cl-confirm-title">
                        <ExclamationCircleFilled aria-hidden />
                        {'确认' + action + ' ' + (intent?.rows.length ?? 0) + ' 门课程？'}
                    </span>
                }
                okText={action}
                cancelText="取消"
                okType={intent?.disable ? 'default' : 'primary'}
                okButtonProps={{ disabled: !!blocked, danger: intent?.disable, autoInsertSpace: false }}
                confirmLoading={busy}
                closable={false}
                keyboard={!busy}
                mask={{ closable: false }}
                cancelButtonProps={{ disabled: busy }}
                onCancel={() => {
                    if (!lock.current) setIntent(undefined);
                }}
                onOk={submit}
            >
                {!!blocked && <Alert type="warning" title={blocked} />}
                {!!intent?.skip && <p>将跳过 {intent.skip} 门状态未变的课程</p>}
                <div className="cl-review">
                    {intent?.rows.map((row) => (
                        <div key={row.course_id}>{row.name}</div>
                    ))}
                </div>
                {intent?.disable && <p>停用后不能新增引用，已有路线保留课程。</p>}
            </AdminModal>
        </div>
    );
}
