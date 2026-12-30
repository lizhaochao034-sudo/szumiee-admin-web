// 仅拷贝勾选分组。新建课程需要重新分配课程、章节、任务及作业的标识。
import { Alert, Button, Checkbox, Empty, Radio, Spin } from 'antd';
import { useRef, useState } from 'react';
import { AdminShortTag } from '../../shared/AdminDisplay';
import { AdminModal } from '../../shared/AdminModal';
import { AdminSelect } from '../../shared/AdminSelect';
import { AdminSearchInput } from '../../shared/AdminSearchInput';
import { useAdminConfirm } from '../../shared/useAdminConfirm';
import { useLocalDraft } from '../../shared/AdminDraftScope';
import { useAbortableQuery } from '../../shared/useAbortableQuery';
import { useCourseFacts } from '../learning-data/useCourseFacts';
import { loadSharedCourseDirectory, loadSharedRouteReferences } from '../learning-data/sharedLearningSnapshot';
import { sharedCourseLevels } from '../learning-data/sharedCourseRepository';
import { copyAssignmentDrafts, type JobDraft } from './assignmentDrafts';
import { courseDraft, newTask, blankChapter, type CourseDraft } from './courseDraftRows';
import { CourseSourceLine } from './CourseAffiliation';
import { referencingRoutes } from './courseEditorModel';
import { readCourse } from './courseSave';

const groups = ['课程基本信息', '课程资源与资料', '课程章节及任务', '章节参考资料', '课程大作业'];
const readReferences = (_: string, signal: AbortSignal) => loadSharedRouteReferences(signal);
const readDirectory = (_: string, signal: AbortSignal) => loadSharedCourseDirectory(signal);
type Props = {
    dirty: boolean;
    originLevel?: string;
    assignmentAccess: boolean;
    close: () => void;
    apply: (patch: Partial<CourseDraft>, jobs?: JobDraft[]) => void;
};

// 按所选内容创建本地草稿，不修改来源课程或其附件。
export default function ReuseCourse({ dirty, originLevel, assignmentAccess, close, apply }: Props) {
    const { result, retry } = useAbortableQuery('all', readDirectory);
    const references = useAbortableQuery('reuse', readReferences);
    const routes = references.result?.value;
    const rows = result?.value ?? [];
    const [query, setQuery] = useState('');
    const [level, setLevel] = useState('');
    const [source, setSource] = useState('');
    const [groupsPicked, setGroups] = useState(groups.slice(0, assignmentAccess ? 5 : 4));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const lock = useRef(false);
    const ask = useAdminConfirm();
    const facts = useCourseFacts(rows.map((row) => row.course_id));
    const matches = rows.filter(
        (row) =>
            row.name.toLowerCase().includes(query.trim().toLowerCase()) &&
            (!level || facts.items[row.course_id]?.level === level),
    );
    const selected = matches.find((row) => row.course_id === source);
    const includes = (n: number) => groupsPicked.includes(groups[n]);
    const valid = !!selected && groupsPicked.length > 0;
    useLocalDraft(!!source, busy);
    async function submit() {
        if (!valid || lock.current) return;
        lock.current = true;
        try {
            if (dirty && !(await ask('覆盖已填写的对应内容？', '确认沿用'))) return;
            setBusy(true);
            setError('');
            const signal = new AbortController().signal;
            const detail = await readCourse(source, signal);
            const data = courseDraft(detail);
            const patch: Partial<CourseDraft> = {};
            if (includes(0)) {
                patch.name = data.name + '（新课）';
                patch.level = originLevel || data.level || '初阶';
                patch.description = data.description;
            }
            if (includes(1)) {
                patch.material_notes = data.material_notes;
                patch.materials = data.materials.map((m) => ({ ...m }));
                patch.uploads = [];
            }
            if (includes(2)) {
                patch.chapters = data.chapters.map((ch, i) => ({
                    ...blankChapter(),
                    no: String(i + 1),
                    name: ch.name,
                    description: ch.description,
                    reference_links: includes(3) ? ch.reference_links?.map((row) => ({ ...row })) : [],
                    library_materials: includes(3) ? ch.library_materials?.map((row) => ({ ...row })) : [],
                    tasks: ch.tasks.map((task, j) => ({
                        ...newTask(task.name, String(j + 1)),
                        description: task.description,
                        requirement: task.requirement,
                        counts_toward_progress: task.counts_toward_progress,
                        estimated_minutes: task.estimated_minutes,
                    })),
                }));
            }
            const jobs = includes(4) && assignmentAccess ? await copyAssignmentDrafts(source, signal) : undefined;
            apply(patch, jobs);
        } catch (e) {
            setError((e instanceof Error ? e.message : '读取失败') + ' 未覆盖当前草稿。');
        } finally {
            lock.current = false;
            setBusy(false);
        }
    }
    return (
        <AdminModal
            open
            destroyOnHidden
            title="沿用已有课程"
            width={740}
            okText="沿用课程"
            cancelText="取消"
            onCancel={close}
            onOk={submit}
            okButtonProps={{ disabled: !valid }}
            confirmLoading={busy}
            mask={{ closable: false }}
            closable={!busy}
            cancelButtonProps={{ disabled: busy }}
            keyboard={!busy}
        >
            <div className="ce-row ce-reuse-search">
                <AdminSearchInput
                    aria-label="搜索课程名称"
                    placeholder="搜索课程名称"
                    disabled={busy}
                    value={query}
                    onQuery={(q) => {
                        setSource('');
                        setQuery(q);
                        setError('');
                    }}
                />
                <AdminSelect
                    aria-label="筛选课程等级"
                    style={{ width: 135 }}
                    disabled={busy}
                    value={level}
                    options={['', ...sharedCourseLevels].map((item) => ({ value: item, label: item || '全部等级' }))}
                    onChange={(value: string) => {
                        setSource('');
                        setLevel(value);
                        setError('');
                    }}
                />
            </div>
            {result?.error && (
                <Alert type="error" title={result.error} action={<Button onClick={retry}>重试</Button>} />
            )}
            {references.result?.error && (
                <Alert
                    type="warning"
                    title="课程来源读取失败"
                    action={<Button onClick={references.retry}>重试路线引用</Button>}
                />
            )}
            {facts.error && (
                <Alert
                    type="warning"
                    title="部分课程的等级和任务数暂不可用。"
                    action={<Button onClick={facts.retry}>重试</Button>}
                />
            )}
            {!result || facts.pending ? (
                <Spin />
            ) : (
                <Radio.Group
                    disabled={busy}
                    value={source}
                    className="ce-reuse"
                    onChange={(e) => {
                        setSource(e.target.value);
                        setError('');
                    }}
                >
                    <div className="ce-reuse-row">
                        <b>课程名称</b>
                        <b>等级</b>
                        <b>章节</b>
                        <b>任务</b>
                    </div>
                    {matches.map((row) => {
                        const info = facts.items[row.course_id];
                        return (
                            <Radio key={row.course_id} aria-label={row.name} value={row.course_id}>
                                <span className="ce-reuse-row">
                                    <span>
                                        <strong>{row.name}</strong>
                                        <CourseSourceLine
                                            routes={routes && referencingRoutes(routes, row.course_id)}
                                            failed={!!references.result?.error}
                                        />
                                    </span>
                                    <span>
                                        {info?.level ? (
                                            <AdminShortTag className="cl-tag">{info.level}</AdminShortTag>
                                        ) : (
                                            '—'
                                        )}
                                    </span>
                                    <span>{info?.chapters ?? row.chapter_count} 章</span>
                                    <span>{info?.tasks ?? '—'} 项</span>
                                </span>
                            </Radio>
                        );
                    })}
                    {!matches.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="无匹配课程" />}
                </Radio.Group>
            )}
            {selected && <p className="ce-copy">已选 · {selected.name}</p>}
            <h4>沿用内容</h4>
            <Checkbox.Group
                className="ce-reuse-groups"
                value={groupsPicked}
                disabled={busy}
                options={groups.map((label, index) => ({
                    label,
                    value: label,
                    disabled: busy || (index === 3 && !includes(2)) || (index === 4 && !assignmentAccess),
                }))}
                onChange={(values) => {
                    const selected = values.map(String);
                    setGroups(
                        selected.includes(groups[2]) ? selected : selected.filter((label) => label !== groups[3]),
                    );
                }}
            />
            {error && <Alert type="error" title={error} />}
        </AdminModal>
    );
}
