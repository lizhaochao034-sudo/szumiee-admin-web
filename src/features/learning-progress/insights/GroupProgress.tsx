// 按发布阶段显示正式课程及名单入口，课程与统计院校随页面选择一起切换。
import { Button, Alert } from 'antd';
import { useLayoutEffect, useRef } from 'react';
import { useListPosition, useViewMemory } from '../../../shared/adminViewSession';
import LearningPageHeader from '../../../shared/LearningPageHeader';
import { releaseKey } from '../courseAudit';
import type { ReleasedCourse } from '../useReleasedStats';
import { ScopeFields, ProgressLine, BackToProgress } from './Elements';
import { numberText, percentText } from './format';
import { StatsNotice } from './Summary';
import { GroupList } from './GroupList';
import { groupKeys } from './groupModel';
import { isLearning, type LearningStatus } from './rosterModel';
import type { Insights } from './useInsights';
import './group.css';

type Open = (course: ReleasedCourse, status?: LearningStatus) => void;

// 同一个数字提供指针和键盘入口。已完成和学习中均来自课卡自身的发布版本。
function CourseCard({
    course,
    number,
    selected,
    open,
    showRoute,
}: {
    course: ReleasedCourse;
    number: number;
    selected: boolean;
    open: Open;
    showRoute: boolean;
}) {
    const progress = course.expected ? course.completion_percent : null;
    const metrics = [
        ['应学', course.expected, undefined],
        ['学习中', course.learning, '学习中'],
        ['已结课', course.completed, '已结课'],
    ] as const;
    return (
        <article className="li-group-course" data-selected={selected} aria-label={course.name}>
            <div className="li-course-title">
                <h3 title={course.name}>
                    <span>{String(number).padStart(2, '0')}</span>
                    {course.name}
                </h3>
                <strong>{percentText(progress)}</strong>
            </div>
            {showRoute && <small>{course.route_name}</small>}
            <ProgressLine value={progress} label={course.name + '完成率'} />
            <div className="li-metrics">
                {metrics.map(([label, value, status]) => (
                    <button
                        type="button"
                        key={label}
                        disabled={value == null}
                        onClick={() => open(course, status)}
                        aria-label={label + ' ' + numberText(value) + ' 人'}
                    >
                        {label}
                        <span>
                            <b>{numberText(value)}</b> 人
                        </span>
                    </button>
                ))}
            </div>
            <footer>
                <button
                    type="button"
                    className="li-text"
                    data-open-course={releaseKey(course)}
                    aria-expanded={selected}
                    onClick={() => open(course)}
                >
                    查看名单
                </button>
            </footer>
        </article>
    );
}

// 仅在主动切课时滚至名单，详情返回由独立的会话滚动记忆恢复。
export function GroupProgress({ model }: { model: Insights }) {
    const sections = useRef(new Map<string, HTMLElement>());
    const list = useRef<HTMLElement>(null);
    const scroll = useRef(false);
    const source = useViewMemory<{ id: string; index: number } | null>('learning-group-origin');
    const active = model.rows.filter(
        (row) =>
            isLearning(row) &&
            (!model.routeId || model.routeId === row.routeId) &&
            (!model.school || model.school === row.school),
    );
    const stages = [...new Set(model.courses.map((item) => item.stage))].map((name) => ({
        name,
        people: active.filter((row) => row.stage === name).length,
        courses: model.courses.filter((item) => item.stage === name),
    }));
    const wanted = model.params.get('courseGroup');
    const course = model.courses.find((item) => releaseKey(item) === wanted);
    useListPosition('learning-group', model.ready);
    useLayoutEffect(() => {
        if (!model.ready || !scroll.current || !list.current) return;
        scroll.current = false;
        list.current.focus({ preventScroll: true });
        list.current.scrollIntoView({ block: 'start' });
    }, [course, model.ready, model.params]);
    function toggle(item?: ReleasedCourse, status?: LearningStatus) {
        scroll.current = !!item;
        model.update(
            {
                ...Object.fromEntries(groupKeys.map((k) => [k, ''])),
                courseGroup: item ? releaseKey(item) : '',
                groupStatus: status ?? '',
            },
            false,
        );
        if (!item)
            requestAnimationFrame(() => {
                const original = Array.from(document.querySelectorAll<HTMLElement>('[data-open-course]')).find(
                    (el) => el.dataset['openCourse'] === wanted,
                );
                original?.focus();
            });
    }
    function jump(name: string) {
        const el = sections.current.get(name);
        el?.focus({ preventScroll: true });
        el?.scrollIntoView({ block: 'start' });
    }
    return (
        <>
            <LearningPageHeader
                eyebrow="LEARNING INSIGHTS"
                title="群体学习进度"
                className="li-heading"
                actionsClassName="admin-controls"
                actions={<BackToProgress onBack={() => model.changeGroup(false)} />}
            />
            <div className="li-group" role="region" aria-label="群体课程汇总">
                <section className="li-card li-group-overview">
                    <div className="li-card-head">
                        <div>
                            <h2>
                                课程完成情况 <small>{model.stats?.data ? model.courses.length : '—'} 门课程</small>
                            </h2>
                            <p className="admin-scope-fields">
                                <span>在训 {model.loaded ? active.length : '—'} 人</span>
                                <span>点击人数查看名单</span>
                            </p>
                        </div>
                        <ScopeFields model={model} />
                    </div>
                    {!!stages.length && (
                        <div className="li-stage-jumps">
                            {stages.map((stage) => (
                                <button
                                    type="button"
                                    key={stage.name}
                                    className={stage.name === '初阶' ? 'li-first' : 'li-second'}
                                    onClick={() => jump(stage.name)}
                                >
                                    {stage.name} <b>{stage.people}</b> 人 <span>{stage.courses.length} 门课程</span>
                                </button>
                            ))}
                        </div>
                    )}
                    {model.load && 'denied' in model.load ? (
                        <Alert
                            type="error"
                            title={model.load.denied ? '无权查看学习情况' : '名单加载失败'}
                            action={model.load.denied ? undefined : <Button onClick={model.retryRoster}>重试</Button>}
                        />
                    ) : (
                        <StatsNotice model={model} />
                    )}
                    {model.ready && wanted && !course && (
                        <Alert type="info" title="原课程版本已不在当前范围，请重新选择课程" />
                    )}
                </section>
                {stages.map((stage) => (
                    <section
                        key={stage.name}
                        tabIndex={-1}
                        data-stage={stage.name}
                        ref={(el) => {
                            if (el) sections.current.set(stage.name, el);
                            else sections.current.delete(stage.name);
                        }}
                        className="li-card li-stage"
                    >
                        <div className="li-card-head">
                            <h2>
                                {stage.name}课程 <small>{stage.courses.length} 门</small>
                            </h2>
                            <span>
                                {stage.name}在训 {stage.people} 人
                            </span>
                        </div>
                        <div className="li-group-grid" data-columns={Math.min(4, stage.courses.length)}>
                            {stage.courses.map((item, i) => (
                                <CourseCard
                                    key={releaseKey(item)}
                                    course={item}
                                    number={i + 1}
                                    showRoute={!model.routeId}
                                    selected={item === course}
                                    open={toggle}
                                />
                            ))}
                        </div>
                    </section>
                ))}
                {course && (
                    <GroupList
                        key={releaseKey(course)}
                        model={model}
                        course={course}
                        collapse={() => toggle()}
                        list={list}
                        origin={source}
                    />
                )}
            </div>
        </>
    );
}
