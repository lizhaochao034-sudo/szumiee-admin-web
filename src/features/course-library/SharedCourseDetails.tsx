// 详情、章节与编辑共用一份课程正文。章节切换不会卸载草稿，也不会提交数据。
import { ArrowLeftOutlined, UploadOutlined } from '@ant-design/icons';
import { Alert, App, Button } from 'antd';
import { Fragment, useState, useRef, useMemo, useLayoutEffect, type ReactNode } from 'react';
import { AdminModal } from '../../shared/AdminModal';
import { useAdminConfirm } from '../../shared/useAdminConfirm';
import { focusInvalid } from '../../shared/focusInvalid';
import { useAdminSession } from '../auth/session';
import type { SharedCourseDetail } from '../learning-data/sharedCourseRepository';
import type { RouteRecord } from '../learning-data/types';
import { chapterHeading, referencingRoutes } from './courseEditorModel';
import { createCourseSaver, type Origin } from './courseSave';
import {
    courseDraft,
    courseEditKey,
    countTasks,
    validateDraft,
    type CourseDraft,
    type DraftChapter,
    type DraftTask,
} from './courseDraftRows';
import { CourseAffiliation } from './CourseAffiliation';
import { CourseInformation, ChapterInformation } from './CourseInformation';
import { CourseTaskGroups } from './CourseTaskGroups';
import CourseDraftChapters from './CourseDraftChapters';
import CourseDraftMaterials from './CourseDraftMaterials';
import SharedCourseAssignments from './SharedCourseAssignments';
import CourseExcelImport from './CourseExcelImport';
import { importCourseChapters } from './courseExcelImport';
import { assignmentWriter, type JobDraft } from './assignmentDrafts';
import ReuseCourse from './ReuseCourse';
import './course-editor.css';

type Props = {
    initial?: SharedCourseDetail;
    creating?: boolean;
    origin?: Origin;
    canWrite: boolean;
    startEditing: boolean;
    chapterId?: string;
    onSelectChapter?: (id?: string) => void;
    headerActions?: ReactNode;
    fromRoute?: boolean;
    routes?: RouteRecord[];
    referencesError?: string;
    retryReferences?: () => void;
    onDirty?: (value: boolean) => void;
    onSaving?: (value: boolean) => void;
    onCancel: () => void;
    onCreated?: (id: string) => void;
};

// 协调课程与章节的查看、编辑、草稿校验和一次保存。
export default function SharedCourseDetails(props: Props) {
    const { initial, creating, origin, headerActions, canWrite, fromRoute, onCancel } = props;
    const { identity } = useAdminSession();
    const { message } = App.useApp();
    const ask = useAdminConfirm();
    const [base, setBase] = useState(() => courseDraft(initial, origin?.level));
    const [value, setValue] = useState(base);
    const [editing, setEditing] = useState(props.startEditing);
    const folds = useState<Record<string, boolean>>({});
    const [basicOpen, setBasicOpen] = useState(true);

    function changeMode(next: boolean) {
        folds[1]({});
        setBasicOpen(true);
        setEditing(next);
    }

    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [validateName, setValidateName] = useState(false);
    const [partial, setPartial] = useState(false);
    const [localKey, setLocalKey] = useState<string>();
    const [review, setReview] = useState(false);
    const [jobs, setJobs] = useState<JobDraft[]>([]);
    const [createdId, setCreatedId] = useState<string>();
    const [jobRevision, refreshJobs] = useState(0);
    const [writeJobs, setWriteJobs] = useState(assignmentWriter);
    const [reuse, setReuse] = useState(false);
    const [importing, setImporting] = useState(false);
    const [saver, setSaver] = useState(() => createCourseSaver(identity.id, initial, origin));
    const lock = useRef(false);
    const root = useRef<HTMLDivElement>(null);
    const position = useRef<{ top: number; key: string } | null>(null);
    const callbacks = useRef(props);
    const editingNow = editing && canWrite;
    const key = props.onSelectChapter ? props.chapterId : localKey;
    const { chapters } = value;
    const index = chapters.findIndex((ch) => ch.key === key);
    const chapter = chapters[index];
    const chapterSelected = !!chapter;
    const title = creating
        ? '新建课程'
        : chapter
          ? editingNow
              ? '章节编辑'
              : '章节详情'
          : editingNow
            ? '课程编辑'
            : '课程详情';
    const baseline = useMemo(() => courseEditKey(base), [base]);
    const bodyChanged = useMemo(() => baseline !== courseEditKey(value), [baseline, value]);
    const dirty = !!jobs.length || (!!creating && !!initial) || partial || bodyChanged;
    const waitingForReferences = !!initial && !creating && bodyChanged && !props.routes;
    const refs = initial && props.routes ? referencingRoutes(props.routes, initial.course_id) : [];
    const saveTitle = chapter && !creating ? '保存章节' : '保存课程';
    const back = fromRoute ? '返回学习路线' : '返回课程库';
    useLayoutEffect(() => {
        callbacks.current = props;
    });
    useLayoutEffect(() => {
        callbacks.current.onDirty?.(dirty);
    }, [dirty]);
    useLayoutEffect(
        () => () => {
            callbacks.current.onDirty?.(false);
            callbacks.current.onSaving?.(false);
        },
        [],
    );
    useLayoutEffect(() => {
        document.title = title + ' · 卓工协会管理后台';
        const host = root.current?.closest<HTMLElement>('[data-admin-scroll]');
        if (!host) return;
        const old = position.current;
        if (!chapterSelected && old) {
            host.scrollTop = old.top;
            const target = Array.from(
                root.current?.querySelectorAll<HTMLButtonElement>('[data-open-chapter]') ?? [],
            ).find((button) => button.dataset.openChapter === old.key);
            target?.focus({ preventScroll: true });
            position.current = null;
        } else host.scrollTop = 0;
    }, [key, title, chapterSelected]);
    function open(next?: string, target?: HTMLElement) {
        if (next && !chapter) {
            const host = (target ?? root.current)?.closest<HTMLElement>('[data-admin-scroll]');
            position.current = { top: host?.scrollTop ?? 0, key: next };
        }
        if (props.onSelectChapter) props.onSelectChapter(next);
        else setLocalKey(next);
    }
    function change(patch: Partial<CourseDraft>) {
        if (!editingNow || busy) return;
        if (patch.name !== undefined) setValidateName(true);
        setValue((v) => ({ ...v, ...patch }));
        setError('');
    }
    function changeChapter(id: string, patch: Partial<DraftChapter>) {
        change({ chapters: chapters.map((ch) => (ch.key === id ? { ...ch, ...patch } : ch)) });
    }
    const taskEdit = editingNow ? (key: string, tasks: DraftTask[]) => changeChapter(key, { tasks }) : undefined;
    const chapterList = {
        chapters,
        disabled: busy,
        open,
        change: editingNow ? (rows: DraftChapter[]) => change({ chapters: rows }) : undefined,
    };
    async function exit() {
        if (lock.current) return;
        if (creating || (fromRoute && props.startEditing)) {
            onCancel();
            return;
        }
        if (
            dirty &&
            !(await ask(partial ? '已有内容写入，退出仅放弃未提交的修改。确认退出？' : '放弃未保存的课程修改？'))
        )
            return;
        let restored = base;
        if (partial && saver.current()) {
            const fresh = saver.current();
            restored = courseDraft(fresh);
            setBase(restored);
            setSaver(createCourseSaver(identity.id, fresh, origin));
            setPartial(false);
        }
        changeMode(false);
        setValue(restored);
        setJobs([]);
        setWriteJobs(assignmentWriter);
        refreshJobs((n) => n + 1);
        setError('');
        if (key && !restored.chapters.some((c) => c.key === key)) open();
    }
    function requestSave() {
        if (value.reportTrial || lock.current || !dirty || !editingNow || waitingForReferences) return;
        const problem = validateDraft(value);
        if (problem) {
            setValidateName(true);
            setError(problem.message);
            if (problem.key) {
                const bad = chapters.find((ch) => ch.key === problem.key);
                if ((chapter && key !== problem.key) || !bad?.name.trim()) open(problem.key);
            } else if (chapter) open();
            requestAnimationFrame(() =>
                requestAnimationFrame(() => {
                    if (!focusInvalid(root.current))
                        root.current?.querySelector<HTMLElement>('.ce-empty button')?.focus();
                }),
            );
            return;
        }
        if (bodyChanged && refs.length > 1) setReview(true);
        else void submit();
    }
    async function submit() {
        if (value.reportTrial || lock.current || !editingNow || !dirty || waitingForReferences) return;
        lock.current = true;
        setBusy(true);
        props.onSaving?.(true);
        setError('');
        try {
            const saved = await saver.prepare(value);
            if (jobs.length) {
                if (creating) setCreatedId(saved.course.course_id);
                try {
                    await writeJobs(saved.course.course_id, jobs, (row) =>
                        setJobs((pending) => pending.filter((item) => item !== row)),
                    );
                } catch (e) {
                    refreshJobs((n) => n + 1);
                    throw Error(
                        '课程正文已保存，大作业未全部确认。' + (e instanceof Error ? e.message : '请核对后重试。'),
                    );
                }
            }
            saver.finish();
            setWriteJobs(assignmentWriter);
            refreshJobs((n) => n + 1);
            setPartial(false);
            setReview(false);
            props.onDirty?.(false);
            props.onSaving?.(false);
            if (origin) {
                origin.publish(saved.course, saved.version);
                return;
            }
            if (creating) {
                props.onCreated?.(saved.course.course_id);
                return;
            }
            const updated = courseDraft(saved.course);
            changeMode(false);
            setBase(updated);
            setValue(updated);
            setSaver(createCourseSaver(identity.id, saved.course));
            if (chapter && updated.chapters[index]?.key !== key) open(updated.chapters[index]?.key);
            void message.success(chapter ? '章节已保存' : '课程已保存');
        } catch (reason) {
            setReview(false);
            setPartial(saver.partial());
            setError(
                (reason instanceof Error ? reason.message : '保存失败，请核对后重试。') +
                    (saver.filesStored() ? ' 已上传的文件仍保留在资料库。' : ''),
            );
            requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('.ce-feedback')?.focus());
        } finally {
            lock.current = false;
            setBusy(false);
            props.onSaving?.(false);
        }
    }
    return (
        <div ref={root} className={creating ? 'ce-creation' : 'cl-page'} aria-busy={busy}>
            {!creating && (
                <header className="cl-heading">
                    <h1>{title}</h1>
                    {headerActions}
                </header>
            )}
            <section className="cl-card ce-panel" aria-label={title} data-editing={editingNow}>
                <div className="ce-summary ce-row">
                    <div>
                        <h2 className={!value.name.trim() ? 'ce-untitled' : undefined}>
                            {value.name.trim() || '未命名课程'}
                        </h2>
                        <small>
                            <span className="learning-counts">
                                <span>{chapters.length} 章</span>
                                <span>{countTasks(chapters)} 项任务</span>
                            </span>
                        </small>
                    </div>
                    <div className="ce-tools">
                        {editingNow ? (
                            <>
                                {creating && (
                                    <Button disabled={busy} onClick={() => setReuse(true)}>
                                        沿用已有课程
                                    </Button>
                                )}
                                <Button
                                    icon={<UploadOutlined aria-hidden />}
                                    disabled={busy}
                                    onClick={() => setImporting(true)}
                                >
                                    Excel 单课导入
                                </Button>
                                <Button danger={!creating} disabled={busy} autoInsertSpace={false} onClick={exit}>
                                    {creating ? '取消' : '退出'}
                                </Button>
                                <Button
                                    type="primary"
                                    aria-label={saveTitle}
                                    disabled={!!value.reportTrial || !dirty || busy || waitingForReferences}
                                    loading={busy}
                                    onClick={requestSave}
                                >
                                    {saveTitle}
                                </Button>
                            </>
                        ) : (
                            <>
                                <Button data-admin-back="" icon={<ArrowLeftOutlined aria-hidden />} onClick={onCancel}>
                                    {back}
                                </Button>
                                {canWrite && (
                                    <Button type="primary" onClick={() => changeMode(true)}>
                                        {chapter ? '编辑章节' : '编辑课程'}
                                    </Button>
                                )}
                            </>
                        )}
                    </div>
                </div>
                {editingNow && value.reportTrial && (
                    <Alert
                        className="ce-feedback"
                        type="warning"
                        showIcon
                        title={
                            '汇报要求“' +
                            (value.reportTrial === 'none' ? '无需汇报' : '需要汇报') +
                            '”仅供试填，接口尚不能保存。撤销试填可继续保存其他内容。'
                        }
                        action={
                            <Button disabled={busy} onClick={() => change({ reportTrial: undefined })}>
                                撤销试填
                            </Button>
                        }
                    />
                )}
                {error && (
                    <div className="ce-feedback" tabIndex={-1}>
                        <Alert type="error" title={error} />
                    </div>
                )}
                {props.referencesError && (
                    <Alert
                        type="warning"
                        title={editingNow ? '路线引用暂时无法读取，请重试后再保存课程正文。' : '路线引用暂时无法读取。'}
                        action={<Button onClick={props.retryReferences}>重试</Button>}
                    />
                )}
                <div className="ce-body">
                    {chapter ? (
                        <Fragment key={chapter.key}>
                            <div className="ce-row ce-chapter">
                                <h2>
                                    <span>第 {index + 1} 章</span>
                                    {chapterHeading(chapter.name)}
                                </h2>
                                <Button icon={<ArrowLeftOutlined aria-hidden />} disabled={busy} onClick={() => open()}>
                                    返回课程
                                </Button>
                            </div>
                            <ChapterInformation
                                value={chapter}
                                disabled={busy}
                                change={editingNow ? (patch) => changeChapter(chapter.key, patch) : undefined}
                            />
                            <CourseTaskGroups
                                chapters={[chapter]}
                                startIndex={index}
                                single
                                disabled={busy}
                                change={taskEdit}
                            />
                            <CourseDraftMaterials
                                chapter={chapter}
                                disabled={busy}
                                change={
                                    editingNow
                                        ? (patch: Partial<DraftChapter>) => changeChapter(chapter.key, patch)
                                        : undefined
                                }
                            />
                        </Fragment>
                    ) : (
                        <>
                            <CourseInformation
                                key={String(editingNow)}
                                affiliation={
                                    <CourseAffiliation
                                        routes={creating ? [] : props.routes && refs}
                                        failed={!!props.referencesError}
                                    />
                                }
                                expanded={basicOpen}
                                validate={validateName}
                                onExpand={setBasicOpen}
                                value={value}
                                disabled={busy}
                                change={editingNow ? change : undefined}
                            />
                            <section className="ce-task-section">
                                <CourseTaskGroups
                                    chapters={chapters}
                                    change={taskEdit}
                                    disabled={busy}
                                    foldState={folds}
                                />
                                {!chapters.length && (
                                    <>
                                        <h3>
                                            章节任务{' '}
                                            <small className="learning-counts">
                                                <span>共 0 章</span>
                                                <span>0 项任务</span>
                                            </small>
                                        </h3>
                                        <CourseDraftChapters {...chapterList} addShortcut />
                                    </>
                                )}
                            </section>
                            <CourseDraftMaterials
                                course={value}
                                disabled={busy}
                                change={editingNow ? change : undefined}
                            />
                            <CourseDraftChapters {...chapterList} />
                        </>
                    )}
                    {/* 保留已读取的大作业，返回课程时先还原正文高度再恢复滚动。 */}
                    <div className="ce-jobs" hidden={chapterSelected}>
                        <SharedCourseAssignments
                            key={jobRevision}
                            courseId={initial?.course_id ?? createdId}
                            disabled={busy}
                            readOnly={!editingNow}
                            jobs={jobs}
                            change={(items) => {
                                setJobs(items);
                                setError('');
                            }}
                        />
                    </div>
                </div>
            </section>
            {reuse && (
                <ReuseCourse
                    dirty={dirty}
                    originLevel={origin?.level}
                    assignmentAccess={identity.write_capabilities?.assignment_write === true}
                    close={() => setReuse(false)}
                    apply={(patch, items) => {
                        change(patch);
                        if (items) setJobs(items);
                        if (key) open();
                        setReuse(false);
                        void message.success('已填入所选内容');
                    }}
                />
            )}
            {importing && (
                <CourseExcelImport
                    courseName={value.name}
                    chapters={chapters}
                    onClose={() => setImporting(false)}
                    onApply={(rows, mode) => {
                        const next = importCourseChapters(chapters, rows, mode);
                        change({ chapters: next });
                        setImporting(false);
                        if (key && !next.some((ch) => ch.key === key)) open();
                    }}
                />
            )}
            <AdminModal
                open={review}
                destroyOnHidden
                title={'保存「' + value.name + '」？'}
                okText={chapter ? '保存章节' : '保存课程'}
                cancelText="取消"
                confirmLoading={busy}
                closable={!busy}
                keyboard={!busy}
                mask={{ closable: false }}
                cancelButtonProps={{ disabled: busy }}
                onCancel={() => {
                    if (!lock.current) setReview(false);
                }}
                onOk={submit}
            >
                <p>有 {refs.length} 条路线引用这门课程。保存对应路线的草稿后才更新引用，已发布路线需另行发布。</p>
                <div className="cl-review">
                    {refs.map((r) => (
                        <div key={r.route_id}>{r.draft?.name ?? r.published?.name}</div>
                    ))}
                </div>
            </AdminModal>
        </div>
    );
}
