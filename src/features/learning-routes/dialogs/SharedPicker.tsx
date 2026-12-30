// 以课程标识多选，搜索和新建返回都保留其他选项。已有的路线课程不能重复添加。
import { Alert, Button, Checkbox, Empty, Spin } from 'antd';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useAbortableQuery } from '../../../shared/useAbortableQuery';
import { AdminShortTag } from '../../../shared/AdminDisplay';
import { CourseSourceLine } from '../../course-library/CourseAffiliation';
import { loadSharedRouteReferences } from '../../learning-data/sharedLearningSnapshot';
import { courseSource, planCourseSelection } from '../courseSelection';
import { AdminModal } from '../../../shared/AdminModal';
import { AdminSearchInput } from '../../../shared/AdminSearchInput';
import { useLocalDraft } from '../../../shared/AdminDraftScope';
import { useCourseFacts } from '../../learning-data/useCourseFacts';
import type { CourseRecord, CourseRef } from '../../learning-data/types';

type PickerProps = {
    routeId?: string;
    target: string;
    courses: CourseRecord[];
    used: Set<string>;
    remaining: number;
    create?: (resume: (id?: string) => void) => void;
    cancel: () => void;
    add: (refs: CourseRef[]) => void;
};

function loadSources(_key: string, signal: AbortSignal) {
    return loadSharedRouteReferences(signal);
}

// 选课时按需读取来源。旧共享引用需明确选择，不能把它伪装成独立复制。
export function SharedPicker({ routeId, target, courses, used, remaining, create, cancel, add }: PickerProps) {
    const list = useRef<HTMLDivElement>(null);
    const [paused, setPaused] = useState(false);
    const [query, setQuery] = useState('');
    const [checked, setChecked] = useState<string[]>([]);
    const [shared, setShared] = useState(false);
    const { result, retry } = useAbortableQuery(routeId ?? 'picker', loadSources);
    const sources = useMemo(
        () => new Map(courses.map(({ course_id: id }) => [id, courseSource(result?.value ?? [], id, routeId)])),
        [courses, result, routeId],
    );
    const plan = planCourseSelection(checked, sources, shared);
    const hasForeign = checked.some((id) => !!sources.get(id)?.origin);
    const nameOf = (id: string) => courses.find((c) => c.course_id === id)?.databaseContent?.name ?? id;
    const active = courses.filter((item) => item.databaseStatus === 'active' && item.databaseContent);
    const facts = useCourseFacts(paused ? [] : active.map((item) => item.course_id));
    const rows = active.filter((course) =>
        course.databaseContent!.name.toLowerCase().includes(query.toLowerCase().trim()),
    );
    const available = rows.map((row) => row.course_id).filter((id) => !used.has(id));
    const selected = available.filter((id) => checked.includes(id));
    const ready =
        !!result?.value &&
        !plan.invalid &&
        !!checked.length &&
        checked.length <= remaining &&
        checked.every((id) => !used.has(id) && active.some((item) => item.course_id === id));
    // 勾选跨路线课程时，新增的确认说明会缩短表体。只让仍持有焦点的课程行回到可见区。
    useLayoutEffect(() => {
        const row = document.activeElement?.closest('tbody tr');
        if (row && list.current?.contains(row)) {
            row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
    }, [checked]);
    useLocalDraft(!paused && checked.length > 0);
    if (paused) return null;
    return (
        <AdminModal
            open
            width={900}
            rootClassName="lr-pick"
            title="添加已有课程"
            cancelText="取消"
            okText={hasForeign && !shared ? '添加至试排' : '添加所选课程'}
            okButtonProps={{ disabled: !ready }}
            onCancel={cancel}
            onOk={() => {
                if (ready) add(plan.refs);
            }}
        >
            <div className="lr-pick-head">
                <strong>{target}</strong>
                {create && (
                    <Button
                        onClick={() => {
                            setPaused(true);
                            create((id) => {
                                setPaused(false);
                                if (id) {
                                    setQuery('');
                                    setChecked((list) => [...new Set([...list, id])]);
                                }
                            });
                        }}
                    >
                        新建课程
                    </Button>
                )}
            </div>
            <AdminSearchInput value={query} onQuery={setQuery} aria-label="搜索课程名称" placeholder="搜索课程名称" />
            <div className="lr-pick-summary">
                <Checkbox
                    disabled={!result?.value || !available.length}
                    indeterminate={!!selected.length && selected.length !== available.length}
                    checked={!!available.length && available.length === selected.length}
                    onChange={(e) =>
                        setChecked(
                            e.target.checked
                                ? [...new Set([...checked, ...available])]
                                : checked.filter((id) => !available.includes(id)),
                        )
                    }
                >
                    全选搜索结果
                </Checkbox>
                <b>已选 {checked.length} 门</b>
            </div>
            {checked.length > remaining && <p role="alert">该阶段还可添加 {remaining} 门课程。</p>}
            {!result && <Spin size="small" />}
            {result?.error && (
                <Alert type="warning" title="课程来源读取失败" action={<Button onClick={retry}>重试路线引用</Button>} />
            )}
            {hasForeign && (
                <div className="lr-copy-note">
                    <Checkbox checked={shared} onChange={(e) => setShared(e.target.checked)}>
                        沿用原共享引用（修改课程将影响源课程）
                    </Checkbox>
                    {!shared && <p>复制添加仅供试排，暂不能保存独立副本，源课程不受影响。</p>}
                    {!!plan.missing.length && <p>未一并选择的前置课程：{plan.missing.map(nameOf).join('、')}</p>}
                    {!!plan.unknown.length && <p>前置关系待核：{plan.unknown.map(nameOf).join('、')}</p>}
                    {plan.invalid && <p role="alert">前置关系存在循环，请调整选择。</p>}
                </div>
            )}
            {facts.error && <Button onClick={facts.retry}>重试读取课程统计</Button>}
            <div className="lr-pick-list" ref={list}>
                {rows.length ? (
                    <table aria-label="课程选择列表">
                        <thead>
                            <tr>
                                {['课程名称', '等级', '章节', '任务', '添加方式'].map((name) => (
                                    <th key={name}>{name}</th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map(({ course_id: id, databaseContent, catalogCounts }) => {
                                const info = facts.items[id];
                                const level = info?.level ?? databaseContent?.level;
                                const exists = used.has(id);
                                const source = sources.get(id);
                                return (
                                    <tr key={id}>
                                        <td>
                                            <Checkbox
                                                disabled={exists || !result?.value}
                                                checked={checked.includes(id)}
                                                onChange={(e) =>
                                                    setChecked(
                                                        e.target.checked
                                                            ? [...checked, id]
                                                            : checked.filter((key) => id !== key),
                                                    )
                                                }
                                            >
                                                {databaseContent?.name}
                                                <CourseSourceLine
                                                    routes={result?.value && source?.related}
                                                    failed={!!result?.error}
                                                />
                                            </Checkbox>
                                        </td>
                                        <td>
                                            {level ? <AdminShortTag className="cl-tag">{level}</AdminShortTag> : '—'}
                                        </td>
                                        <td>{info?.chapters ?? catalogCounts?.chapters ?? '—'} 章</td>
                                        <td>{info?.tasks ?? catalogCounts?.tasks ?? '—'} 项</td>
                                        <td data-in-route={exists}>
                                            <AdminShortTag>
                                                {exists
                                                    ? '已在本路线'
                                                    : !result?.value
                                                      ? '待核对'
                                                      : source?.origin
                                                        ? shared
                                                            ? '共享添加'
                                                            : '复制添加'
                                                        : '可添加'}
                                            </AdminShortTag>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                ) : (
                    <Empty
                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                        description={
                            query.trim() &&
                            courses.some((item) =>
                                item.databaseContent?.name.toLowerCase().includes(query.toLowerCase().trim()),
                            )
                                ? '当前匹配项不可选，仅已启用的课程可添加到路线'
                                : '暂无匹配的可用课程'
                        }
                    />
                )}
            </div>
        </AdminModal>
    );
}
