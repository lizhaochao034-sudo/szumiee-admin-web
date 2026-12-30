// 三栏右侧的只读详情。章节在本栏内展开，返回时恢复原章节按钮的焦点。
import { ArrowLeftOutlined, RightOutlined } from '@ant-design/icons';
import { chapterHeading } from '../../course-library/courseEditorModel';
import { TaskNature } from '../../learning-data/LearningLabels';
import { Button } from 'antd';
import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import SharedCourseAssignments from '../../course-library/SharedCourseAssignments';
import { CourseResources } from '../../course-library/CourseResources';
import type { CourseContent } from '../../learning-data/types';

type DetailProps = {
    courseId: string;
    content: CourseContent;
    disabled?: boolean;
};

// 资料和作业均只读，点击课程标题才离开路线看板。
export function CourseDetail({ courseId, content, disabled }: DetailProps) {
    const [chapterId, setChapterId] = useState<string>();
    const [head, setHead] = useState<Element | null>(null);
    const host = useRef<HTMLDivElement>(null);
    const previous = useRef<{ id: string; scroll: number } | undefined>(undefined);
    const chapter = content.chapters.find((row) => row.chapter_id === chapterId);
    useLayoutEffect(() => {
        const panel = host.current?.closest('.lr-detail');
        const scroll = panel?.querySelector('.lr-scroll');
        if (!panel || !scroll) return;
        setHead(panel.querySelector('.lr-detail-head'));
        if (chapter) {
            scroll.scrollTop = 0;
            host.current?.querySelector('h3')?.focus({ preventScroll: true });
        } else if (previous.current) {
            scroll.scrollTop = previous.current.scroll;
            Array.from(panel.querySelectorAll<HTMLButtonElement>('[data-chapter]'))
                .find((btn) => btn.dataset.chapter === previous.current?.id)
                ?.focus({ preventScroll: true });
            previous.current = undefined;
        }
    }, [chapter]);
    if (chapter) {
        const back = (
            <Button data-admin-back="" icon={<ArrowLeftOutlined aria-hidden />} onClick={() => setChapterId(undefined)}>
                返回章节
            </Button>
        );
        return (
            <div className="lr-inline-chapter" ref={host}>
                {head ? createPortal(back, head) : back}
                <h3 tabIndex={-1}>
                    <span>第 {content.chapters.indexOf(chapter) + 1} 章</span> {chapterHeading(chapter.name)}
                </h3>
                <h4>
                    本章任务 <small>{chapter.tasks.length} 项</small>
                </h4>
                {chapter.tasks.length ? (
                    <ol className="lr-tasks">
                        {chapter.tasks.map((task, i) => (
                            <li key={task.task_id}>
                                <span className="lr-number">{String(i + 1).padStart(2, '0')}</span>
                                <div>
                                    <div className="lr-task-title">
                                        <strong>{task.name}</strong>
                                        <TaskNature value={task.requirement} />
                                    </div>
                                    <div>
                                        {task.estimated_minutes > 0
                                            ? '预计 ' + task.estimated_minutes + ' 分钟'
                                            : '未填写时长'}
                                    </div>
                                    {task.description && <div className="lr-description">{task.description}</div>}
                                </div>
                            </li>
                        ))}
                    </ol>
                ) : (
                    <p>本章暂无任务</p>
                )}
                <CourseResources
                    chapter
                    items={[...(chapter.references ?? []), ...(chapter.library_materials ?? [])]}
                />
            </div>
        );
    }
    return (
        <>
            <div hidden ref={host} />
            <CourseResources items={content.materials ?? []} notes={content.material_notes} />
            <div className="lr-chapter-heading">
                <strong>课程章节</strong>
            </div>
            {content.chapters.length ? (
                <div className="lr-chapters">
                    {content.chapters.map((row, index) => (
                        <button
                            key={row.chapter_id}
                            data-chapter={row.chapter_id}
                            type="button"
                            disabled={disabled}
                            onClick={(event) => {
                                previous.current = {
                                    id: row.chapter_id,
                                    scroll: event.currentTarget.closest('.lr-scroll')?.scrollTop ?? 0,
                                };
                                setChapterId(row.chapter_id);
                            }}
                        >
                            <span className="lr-number">{index + 1}</span>
                            <strong>{chapterHeading(row.name)}</strong>
                            <small>{row.tasks.length}项任务</small>
                            <RightOutlined aria-hidden />
                        </button>
                    ))}
                </div>
            ) : (
                <p>暂无章节</p>
            )}
            <div className="lr-course-extras">
                <SharedCourseAssignments courseId={courseId} readOnly />
            </div>
        </>
    );
}
