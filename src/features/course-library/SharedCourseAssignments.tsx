// “应用修改”只回填当前课程草稿。实际写入跟随课程保存，单独校验作业权限及回执。
import { PlusOutlined } from '@ant-design/icons';
import { Alert, Button, Empty, Spin, Tag } from 'antd';
import { useEffect, useId, useRef, useState } from 'react';
import { useAbortableQuery } from '../../shared/useAbortableQuery';
import { useAdminSession } from '../auth/session';
import { readAssignments, downloadAssignmentFile, type AssignmentFile } from './sharedAssignmentApi';
import { jobDraft, sameJob, type JobDraft } from './assignmentDrafts';
import AssignmentDialog from './AssignmentDialog';
import styles from './CourseLibrary.module.css';

// 待提交的作业附件只在当前草稿存在时提供下载，替换或退出即释放临时地址。
function DraftAttachment({ file }: { file: File }) {
    const anchor = useRef<HTMLAnchorElement>(null);
    useEffect(() => {
        const link = anchor.current;
        if (!link) return;
        const url = URL.createObjectURL(file);
        link.href = url;
        return () => URL.revokeObjectURL(url);
    }, [file]);
    return (
        <a ref={anchor} download={file.name}>
            {file.name}
        </a>
    );
}

function AttachmentLink({ file }: { file: AssignmentFile }) {
    const [failure, setFailure] = useState('');
    async function downloadFile(path: string) {
        setFailure('');
        try {
            await downloadAssignmentFile(path, file);
        } catch (error) {
            setFailure(error instanceof Error ? error.message : '无法读取附件');
        }
    }
    const url = URL.canParse(file.download_url, window.location.origin)
        ? new URL(file.download_url, window.location.origin)
        : undefined;
    if (url?.origin === window.location.origin && url.pathname.startsWith('/api/auth/learning/')) {
        return (
            <>
                <a
                    href={url.pathname + url.search}
                    onClick={(event) => {
                        event.preventDefault();
                        void downloadFile(url.pathname + url.search);
                    }}
                >
                    {file.original_name}
                </a>
                {failure && <span role="alert">{failure}</span>}
            </>
        );
    }
    return <span>{file.original_name}（无法下载）</span>;
}

type Props = {
    courseId?: string;
    readOnly?: boolean;
    disabled?: boolean;
    jobs?: JobDraft[];
    change?: (items: JobDraft[]) => void;
};

// 读取整门课程的大作业，编辑结果先交给父草稿。
export default function SharedCourseAssignments({ courseId, readOnly, disabled, jobs = [], change }: Props) {
    const { identity } = useAdminSession();
    const heading = useId();
    const [editor, setEditor] = useState<{ initial: JobDraft; adding: boolean }>();
    const { result, retry } = useAbortableQuery(courseId, readAssignments);
    const list = result?.value;
    const canWrite =
        !!change &&
        !readOnly &&
        identity.write_capabilities?.business_admin === true &&
        identity.write_capabilities?.assignment_write === true &&
        (!courseId || list?.can_write);
    const rows = (list?.items ?? []).map(
        (row) => jobs.find((item) => item.current?.assignment_id === row.assignment_id) ?? jobDraft(row),
    );
    rows.push(...jobs.filter((job) => !job.current || !rows.some((row) => row.key === job.key)));
    function apply(row: JobDraft) {
        const rest = jobs.filter((item) => item.key !== row.key);
        if (row.current && sameJob(jobDraft(row.current), row)) change?.(rest);
        else
            change?.(
                jobs.some((item) => item.key === row.key)
                    ? jobs.map((item) => (item.key === row.key ? row : item))
                    : [...jobs, row],
            );
        setEditor(undefined);
    }
    return (
        <section className={styles.chapterDirectory + ' ' + styles.assignmentsPanel} aria-labelledby={heading}>
            <header className={styles.taskPanelHeading}>
                <h2 id={heading}>课程大作业</h2>
                {canWrite ? (
                    <Button
                        icon={<PlusOutlined aria-hidden />}
                        disabled={disabled}
                        onClick={() => setEditor({ adding: true, initial: jobDraft() })}
                    >
                        新增大作业
                    </Button>
                ) : (
                    !readOnly && (!courseId || list) && <Tag>只读</Tag>
                )}
            </header>
            {result?.error && (
                <Alert type="error" title={result.error} action={<Button onClick={retry}>重试</Button>} />
            )}
            {courseId && !result && <Spin size="small" />}
            {(!courseId || list || rows.length > 0) &&
                (rows.length ? (
                    <ul className={styles.chapterList}>
                        {rows.map((item) => {
                            const orig = item.current;
                            const files = orig?.attachments.filter((a) => !item.removedIds.includes(a.file_id)) ?? [];
                            return (
                                <li key={item.key} className={styles.assignmentRow}>
                                    <div className={styles.sharedTaskDetails}>
                                        <strong>{item.name}</strong>
                                        {item.description && <p className={styles.description}>{item.description}</p>}
                                        {item.requirement ? (
                                            <p>
                                                要求 PDF：
                                                <DraftAttachment file={item.requirement} />
                                            </p>
                                        ) : orig?.requirement_pdf ? (
                                            <p>
                                                要求 PDF：
                                                <AttachmentLink file={orig.requirement_pdf} />
                                            </p>
                                        ) : (
                                            <p>暂无可下载的要求 PDF</p>
                                        )}
                                        {!!(files.length + item.attachments.length) && (
                                            <ul className={styles.assignmentFiles} aria-label="配套资料">
                                                {files.map((file) => (
                                                    <li key={file.file_id}>
                                                        <AttachmentLink file={file} />
                                                    </li>
                                                ))}
                                                {item.attachments.map((file, i) => (
                                                    <li key={i}>
                                                        <DraftAttachment file={file} />
                                                    </li>
                                                ))}
                                            </ul>
                                        )}
                                    </div>
                                    {canWrite && (
                                        <Button
                                            autoInsertSpace={false}
                                            type="link"
                                            disabled={disabled}
                                            onClick={() => setEditor({ adding: false, initial: item })}
                                        >
                                            编辑
                                        </Button>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                ) : (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无课程大作业" />
                ))}
            {editor && canWrite && <AssignmentDialog {...editor} apply={apply} close={() => setEditor(undefined)} />}
        </section>
    );
}
