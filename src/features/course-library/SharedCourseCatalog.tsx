// 列表只展示当前课程。切换页码、检索或应用筛选后清空本页勾选。
import { ExclamationCircleFilled } from '@ant-design/icons';
import { Alert, App, Button, Checkbox, Spin } from 'antd';
import { useLayoutEffect, useRef, useState } from 'react';
import { AdminSearchInput } from '../../shared/AdminSearchInput';
import { AdminColumnFilter } from '../../shared/AdminColumnFilter';
import { AdminEmptyState, AdminReferenceList, AdminStatusTag } from '../../shared/AdminDisplay';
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
import type { RouteRecord } from '../learning-data/types';
import { referencingRoutes } from './courseEditorModel';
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
type Filter = 'level' | 'status';
type View = { query: string; level: string[]; status: string[]; page: number };
type Intent = { disable: boolean; rows: SharedCourse[]; skip: number };
const empty: View = { query: '', level: [], status: [], page: 1 };
const size = 20;
const status = (row: SharedCourse) => (row.status === 'disabled' ? '已停用' : '已启用');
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
    const [filter, setFilter] = useState(initial ?? empty);
    const [picked, setPicked] = useState<string[]>([]);
    const [intent, setIntent] = useState<Intent>();
    const [busy, setBusy] = useState(false);
    const [failure, setFailure] = useState('');
    const lock = useRef(false);
    const card = useRef<HTMLDivElement>(null);
    const { message } = App.useApp();
    useLocalDraft(false, busy);
    const { query, status: states, level: levels, page } = filter;
    const term = query.trim().toLocaleLowerCase();
    const matches = courses.filter(
        (row) => row.name.toLocaleLowerCase().includes(term) && (!states.length || states.includes(status(row))),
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
    const loading = !!levels.length && facts.pending;
    const rows = visibleMatches.slice(first, first + size);
    const selection = rows.filter((row) => picked.includes(row.course_id));
    const ids = rows.map(idOf);
    const canWrite = Boolean(onAvailabilityChanged);
    const returnTo = useReturnPosition(hidden);
    useListPosition('courses', !hidden && !loading);
    useLayoutEffect(() => remember(filter), [remember, filter]);
    if (page > pages && !loading && !facts.error) setFilter({ ...filter, page: pages });
    function move(next: Partial<View>) {
        setFilter({ ...filter, page: 1, ...next });
        setPicked([]);
        if (next.page) requestAnimationFrame(() => card.current?.closest('[data-admin-scroll]')?.scrollTo({ top: 0 }));
    }
    function apply(key: Filter, items: string[]) {
        move({ [key]: items });
    }
    function plan(items: SharedCourse[], disable: boolean) {
        const rows = items.filter((c) => (c.status === 'disabled') !== disable);
        if (rows.length && canWrite && !lock.current) setIntent({ rows, disable, skip: items.length - rows.length });
    }
    const action = intent?.disable ? '停用' : '启用';
    async function submit() {
        if (!intent || !onAvailabilityChanged || lock.current) return;
        lock.current = true;
        setBusy(true);
        setFailure('');
        const saved: CourseAvailability[] = [];
        const failed: string[] = [];
        try {
            for (const course of intent.rows) {
                try {
                    saved.push(await setCourseAvailability(course, intent.disable));
                } catch (e) {
                    failed.push(course.name + '（' + (e instanceof Error ? e.message : '结果未确认') + '）');
                }
            }
            onAvailabilityChanged(saved);
            setPicked((old) => old.filter((id) => !saved.some((item) => item.course_id === id)));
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
                            onClick={() => plan(selection, false)}
                        >
                            批量启用
                        </Button>
                        <Button
                            danger
                            disabled={!selection.some((c) => c.status !== 'disabled')}
                            onClick={() => plan(selection, true)}
                        >
                            批量停用
                        </Button>
                    </>
                )}
                <span>
                    筛选结果 <b>{loading ? '—' : visibleMatches.length}</b> 门
                </span>
                <Button onClick={() => move(empty)}>清空筛选</Button>
            </div>
            {!!(states.length + levels.length) && (
                <div className="cl-chips" role="group" aria-label="当前筛选条件">
                    {(['level', 'status'] as const).flatMap((key) =>
                        filter[key].map((v) => (
                            <button
                                key={key + v}
                                type="button"
                                aria-label={'移除' + v}
                                onClick={() =>
                                    apply(
                                        key,
                                        filter[key].filter((x) => x !== v),
                                    )
                                }
                            >
                                {key === 'level' ? '等级' : '状态'} · {v}　×
                            </button>
                        )),
                    )}
                </div>
            )}
            <div className="cl-grid">
                <table aria-label="课程目录">
                    <colgroup>
                        {[4, 5, 20, 9, 8, 8, 10, 26, 10].map((n, i) => (
                            <col key={i} style={{ width: n + '%' }} />
                        ))}
                    </colgroup>
                    <thead>
                        <tr>
                            <th>
                                <Checkbox
                                    aria-label="全选本页课程"
                                    disabled={!canWrite || !rows.length}
                                    checked={!!rows.length && selection.length === rows.length}
                                    indeterminate={!!selection.length && selection.length < rows.length}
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
                                    options={choices(['已启用', '已停用'])}
                                    selected={states}
                                    apply={(v) => apply('status', v)}
                                />
                            </th>
                            <th>路线引用</th>
                            <th>操作</th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((course, i) => {
                            const id = course.course_id;
                            const fact = facts.items[id];
                            const enabled = course.status !== 'disabled';
                            const name = course.name || '未命名课程';
                            const checked = picked.includes(id);
                            const refs =
                                routes &&
                                referencingRoutes(routes, id).map(
                                    (row) => row.draft?.name || row.published?.name || '未命名路线',
                                );
                            return (
                                <tr key={id} data-selected={checked}>
                                    <td>
                                        <Checkbox
                                            aria-label={'选择' + name}
                                            disabled={!canWrite}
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
                                    <td>{fact?.level ? <span className="cl-tag">{fact.level}</span> : '—'}</td>
                                    <td>
                                        <b>{fact?.chapters ?? course.chapter_count}</b> 章
                                    </td>
                                    <td>
                                        <b>{fact?.tasks ?? '—'}</b> 项
                                    </td>
                                    <td>
                                        <AdminStatusTag enabled={enabled} />
                                    </td>
                                    <td>{refs ? <AdminReferenceList names={refs} /> : '—'}</td>
                                    <td>
                                        {canWrite ? (
                                            <button
                                                type="button"
                                                className="cl-switch"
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
            {!rows.length && (loading ? <Spin /> : <AdminEmptyState label="课程" filtered />)}
            <div className="cl-paging">
                <span>共 {loading ? '—' : visibleMatches.length} 条</span>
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
                okButtonProps={{ danger: intent?.disable, autoInsertSpace: false }}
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
