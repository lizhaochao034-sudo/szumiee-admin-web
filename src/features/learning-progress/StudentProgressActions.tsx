// 教师确认只提交当前学员及选定报名版本，个人表格只使用此详情的数据。
import { DownloadOutlined } from '@ant-design/icons';
import { Alert, Button, Tooltip } from 'antd';
import { useContext, useRef, useLayoutEffect, useEffect, useState } from 'react';
import { AdminModal } from '../../shared/AdminModal';
import { AdminSelect } from '../../shared/AdminSelect';
import { PersonalExport } from './insights/ExportDialogs';
import { DirectPassDialog } from './insights/DirectPassDialog';
import { passCandidates } from './insights/passModel';
import { LearningActionContext } from './insights/learningActions';
import type { ProfileScope } from './insights/profileModel';
import { useAdminSession } from '../auth/session';
import CourseConfirmation from './CourseConfirmation';
import type { StudentDetail } from './model';
import { readSharedStudentProgress } from './progressApi';

// 权限独立检查，绝不以教师关系代替管理员直接通过。
export default function StudentProgressActions({
    scope,
    loading,
    student,
    onChange,
}: {
    scope: ProfileScope;
    loading: boolean;
    student: StudentDetail;
    onChange: (value: StudentDetail) => void;
}) {
    const { identity } = useAdminSession();
    const canConfirm = identity['write_capabilities']?.['course_confirmation_write'] === true;
    const { directPass } = useContext(LearningActionContext);
    const [exporting, setExporting] = useState(false);
    const [passing, setPassing] = useState(false);
    const authorized = passCandidates(student, scope, directPass);
    const passNote = !directPass ? '当前未开放管理员直接通过' : !authorized.length ? '当前阶段暂无可通过课程' : '';

    const [selecting, setSelecting] = useState(false);
    const [selected, setSelected] = useState<string>();
    const [confirmedCourse, setConfirmedCourse] = useState<string>();
    const [refreshing, setRefreshing] = useState(false);
    const load = useRef<AbortController | null>(null);
    const restore = useRef(false);
    const directButton = useRef<HTMLButtonElement>(null);
    const exportButton = useRef<HTMLButtonElement>(null);
    useEffect(() => () => load.current?.abort(), []);
    useLayoutEffect(() => {
        if (!restore.current || passing || loading || refreshing) return;
        const next = directButton.current?.disabled ? exportButton.current : directButton.current;
        next?.focus({ preventScroll: true });
        restore.current = false;
    }, [loading, passing, refreshing]);
    const [error, setError] = useState('');
    const candidates = student.courses.filter(
        (course) => course.versionId && course.state !== 'completed' && !course.archived,
    );
    const course = student.courses.find((item) => item.versionId === confirmedCourse);

    async function refresh() {
        if (load.current) return;
        const controller = new AbortController();
        load.current = controller;
        setRefreshing(true);
        setError('');
        try {
            const result = await readSharedStudentProgress(student.id, controller.signal);
            if (controller.signal.aborted) return;
            if (result) onChange(result);
            else setError('无法读取该学员的最新记录。');
        } catch {
            if (!controller.signal.aborted) setError('暂时无法读取最新学习记录。');
        } finally {
            load.current = null;
            if (!controller.signal.aborted) setRefreshing(false);
        }
    }

    return (
        <>
            {canConfirm && (
                <Button
                    disabled={refreshing || !!error}
                    onClick={() => {
                        setSelected(undefined);
                        setSelecting(true);
                    }}
                >
                    老师直接确认
                </Button>
            )}
            <Tooltip title={passNote}>
                <span>
                    <Button
                        ref={directButton}
                        disabled={!authorized.length || refreshing || !!error}
                        type="primary"
                        className="li-direct"
                        onClick={() => setPassing(true)}
                    >
                        管理员直接通过
                    </Button>
                </span>
            </Tooltip>
            <Button
                ref={exportButton}
                disabled={refreshing || !!error}
                type="primary"
                icon={<DownloadOutlined aria-hidden />}
                onClick={() => setExporting(true)}
            >
                个人导出
            </Button>
            {passing && directPass && (
                <DirectPassDialog
                    student={student}
                    action={directPass}
                    available={authorized}
                    onClose={() => {
                        restore.current = true;
                        setPassing(false);
                    }}
                    refresh={() => void refresh()}
                />
            )}
            {exporting && <PersonalExport student={student} onClose={() => setExporting(false)} />}
            <AdminModal
                width={540}
                open={canConfirm && selecting}
                title="老师直接确认"
                okText="核对报名与依据"
                cancelText="取消"
                onCancel={() => setSelecting(false)}
                okButtonProps={{ disabled: !selected }}
                cancelButtonProps={{ autoInsertSpace: false }}
                onOk={() => {
                    setConfirmedCourse(selected);
                    setSelecting(false);
                }}
            >
                <p>
                    当前学员：{student.name} · {student.account}
                </p>
                {candidates.length ? (
                    <AdminSelect
                        aria-label="选择报名课程"
                        value={selected}
                        onChange={setSelected}
                        style={{ width: '100%' }}
                        options={candidates.map((item) => ({
                            value: item.versionId,
                            label: item.name + ' · v' + item.version,
                        }))}
                    />
                ) : (
                    <Alert type="info" title="暂无可确认的报名版本。" />
                )}
            </AdminModal>
            {canConfirm && course?.versionId && (
                <CourseConfirmation
                    key={course.versionId}
                    rows={[student]}
                    fixedAccountId={student.id}
                    course={{
                        course_id: course.id,
                        version_id: course.versionId,
                        name: course.name,
                        version_number: course.version,
                    }}
                    onClose={() => setConfirmedCourse(undefined)}
                    onSaved={() => void refresh()}
                />
            )}
            {error && (
                <Alert type="warning" title={error} action={<Button onClick={() => void refresh()}>重试读取</Button>} />
            )}
        </>
    );
}
