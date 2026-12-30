// 个人课程、章节与任务逐级展开。任务性质和实际完成情况分别显示。
import { DownOutlined, UpOutlined } from '@ant-design/icons';
import { Alert, Button, Empty, Spin } from 'antd';
import { useLayoutEffect, useRef, useState } from 'react';
import type { CourseProgress } from '../model';
import { LearningTag } from './Elements';
import { progressText, type ProfileScope, type StudyRecord } from './profileModel';

function Chapters({ course, facts }: { course: CourseProgress; facts?: StudyRecord['facts'] }) {
    const required = facts?.reportRequired;
    return (
        <>
            <div className="li-prior">
                <span className="admin-related-fields">
                    <span>前置课程</span>
                    <span>{facts?.prerequisites ? facts.prerequisites.join('、') || '无' : '待核对'}</span>
                </span>
                <span className="admin-related-fields">
                    <span>汇报要求</span>
                    <span>{required == null ? '待核对' : required ? '需要汇报' : '无需汇报'}</span>
                </span>
                {facts?.blockedBy && (
                    <span className="admin-related-fields">
                        <span>未开放原因</span>
                        <span>{facts.blockedBy}</span>
                    </span>
                )}
                {facts?.reportResult && (
                    <span className="admin-related-fields">
                        <span>汇报结果</span>
                        <span>{facts.reportResult}</span>
                    </span>
                )}
                {facts?.reviewer && (
                    <span className="admin-related-fields">
                        <span>确认人</span>
                        <span>{facts.reviewer}</span>
                    </span>
                )}
            </div>
            {course.chapters.map((chapter) => (
                <section className="li-chapter" key={chapter.id}>
                    <h4>
                        {chapter.name}
                        {chapter.accessible === false ? (
                            <LearningTag label="未解锁" />
                        ) : chapter.accessible === undefined ? (
                            <small>开放状态待核对</small>
                        ) : null}
                    </h4>
                    {chapter.tasks.map((task) => (
                        <div key={task.id} className="li-study-task">
                            <span>
                                {task.name}
                                {task.counts === false && <small>（不计入进度）</small>}
                            </span>
                            <span className="li-requirement" data-kind={task.requirement}>
                                {task.requirement === 'required'
                                    ? '必做'
                                    : task.requirement === 'optional'
                                      ? '选做'
                                      : '待核对'}
                            </span>
                            <LearningTag label={task.done === null ? '暂无记录' : task.done ? '已完成' : '未完成'} />
                        </div>
                    ))}
                    {!chapter.tasks.length && (
                        <p className="li-muted">{chapter.accessible === false ? '当前章节尚未开放' : '暂无任务记录'}</p>
                    )}
                </section>
            ))}
            {!course.chapters.length && <p className="li-muted">暂无章节任务记录</p>}
            <p className="li-history admin-scope-fields">
                <span>课程版本 {course.version != null ? 'v' + course.version : '待核对'}</span>
                <span>课程进度 {course.percent == null ? '—' : course.percent + '%'}</span>
                {!!course.total?.count && (
                    <span>
                        任务完成 {course.total.done}/{course.total.count}
                    </span>
                )}
                {facts?.evidence && <span>依据 {facts.evidence}</span>}
                {course.state === 'completed' && <span>{facts?.method || '结课来源待核对'}</span>}
            </p>
        </>
    );
}

function CourseItem({ record, expanded, toggle }: { record: StudyRecord; expanded: boolean; toggle: () => void }) {
    const { course, number, name, history, status, note, facts } = record;
    return (
        <article className="li-record" data-progress={status} data-record={record.key}>
            <button type="button" className="li-record-head" aria-expanded={expanded} onClick={toggle}>
                <span className="li-record-line">
                    <span className="li-ordinal">{String(number).padStart(2, '0')}</span>
                    <strong>{name}</strong>
                    <LearningTag label={status} />
                </span>
                <span className="li-record-open">
                    {expanded ? '收起章节' : '展开章节'}
                    {expanded ? <UpOutlined /> : <DownOutlined />}
                </span>
                <span className="li-record-summary">
                    <span className="admin-related-fields">
                        <span>助教</span>
                        <span>{facts?.tutor || course?.tutor || '—'}</span>
                    </span>
                    <strong>必做进度 {progressText(facts?.required ?? course?.required)}</strong>
                    {history && (
                        <span className="admin-related-fields">
                            <span>{course?.version == null ? '未绑定版本' : 'v' + course.version}</span>
                            <span>归属待核</span>
                        </span>
                    )}
                </span>
            </button>
            {expanded && (
                <div className="li-record-body">
                    {note && <p className="li-history">{note}</p>}
                    {course && <Chapters course={course} facts={facts} />}
                </div>
            )}
        </article>
    );
}

// 长记录只滚动课程区。手机和低窗口下允许正文定位，并保持已展开的同一门课。
export function StudyRecords({
    scope,
    error,
    loading,
    retry,
}: {
    scope: ProfileScope;
    error?: string;
    loading: boolean;
    retry: () => void;
}) {
    const [open, setOpen] = useState<string[]>([]);
    const scroll = useRef<HTMLDivElement>(null);
    const positioned = useRef(false);
    const stages = scope.stages.filter((s) => !s.history);
    function locate(key: string, stage = false, initial = false) {
        const host = scroll.current;
        const element = Array.from(
            host?.querySelectorAll<HTMLElement>(stage ? '[data-study-stage]' : '[data-record]') ?? [],
        ).find((el) => el.dataset[stage ? 'studyStage' : 'record'] === key);
        if (!host || !element) return;
        if (host.scrollHeight > host.clientHeight) {
            host.scrollTop += element.getBoundingClientRect().top - host.getBoundingClientRect().top;
        } else if (!initial) element.scrollIntoView({ block: 'start' });
        if (!initial) element.querySelector('button')?.focus({ preventScroll: true });
    }
    useLayoutEffect(() => {
        if (loading || positioned.current || !scope.focus) return;
        positioned.current = true;
        locate(scope.focus.key, false, true);
    }, [scope.focus, loading]);
    return (
        <section className="li-card li-studies">
            <div className="li-card-head">
                <h2>课程学习记录</h2>
                <div className="li-study-controls">
                    {stages.map((stage) => (
                        <button
                            type="button"
                            key={stage.name}
                            className={stage.name === '初阶' ? 'li-first' : 'li-second'}
                            onClick={() => locate(stage.name, true)}
                        >
                            {stage.name} {stage.progress ? stage.progress.done + '/' + stage.progress.count : '—'}
                        </button>
                    ))}
                    <button
                        type="button"
                        onClick={() => scope.focus && locate(scope.focus.key)}
                        disabled={!scope.focus}
                    >
                        定位在学课程
                    </button>
                </div>
            </div>
            <div ref={scroll} role="region" aria-label="课程学习记录" tabIndex={0} className="li-records">
                {error && <Alert type="warning" title={error} action={<Button onClick={retry}>重试</Button>} />}
                {loading ? (
                    <Spin aria-label="核对课程版本" />
                ) : (
                    scope.stages.map((stage) => (
                        <section key={stage.name} data-study-stage={stage.name} className="li-study-block">
                            <h3>
                                {stage.name}
                                {!stage.history && '课程'}
                                {!stage.history && (
                                    <small>
                                        {stage.progress
                                            ? stage.progress.done + ' / ' + stage.progress.count + ' 门已结课'
                                            : '进度待核对'}
                                    </small>
                                )}
                            </h3>
                            {stage.items.map((record) => (
                                <CourseItem
                                    key={record.key}
                                    record={record}
                                    expanded={open.includes(record.key)}
                                    toggle={() =>
                                        setOpen((previous) =>
                                            previous.includes(record.key)
                                                ? previous.filter((x) => x !== record.key)
                                                : [...previous, record.key],
                                        )
                                    }
                                />
                            ))}
                        </section>
                    ))
                )}
                {!loading && !scope.stages.length && (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无课程记录" />
                )}
            </div>
        </section>
    );
}
