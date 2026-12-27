// 大作业的要求、PDF 与配套资料先在弹窗内编辑，应用时交给父表单。
import { PlusOutlined, UploadOutlined } from '@ant-design/icons';
import { Button, Input, type InputRef } from 'antd';
import { useId, useRef, useState } from 'react';
import { AdminModal } from '../../shared/AdminModal';
import { useAdminConfirm } from '../../shared/useAdminConfirm';
import { useLocalDraft } from '../../shared/AdminDraftScope';
import { assignmentFileLimits } from './sharedAssignmentApi';
import { extensions, jobFileError, sameJob, type JobDraft } from './assignmentDrafts';
import { checkPdf } from './courseUploads';

type Props = { initial: JobDraft; adding: boolean; apply: (row: JobDraft) => void; close: () => void };

// 取消时丢弃弹窗内的改动，应用时仍不写入服务器。
export default function AssignmentDialog({ initial, adding, apply, close }: Props) {
    const [draft, setDraft] = useState(initial);
    const errorId = useId();
    const [error, setError] = useState<{ field: 'name' | 'pdf' | 'extra'; message: string }>();
    const [checking, setChecking] = useState(false);
    const pdfRequest = useRef(0);
    const requirement = useRef<HTMLInputElement>(null);
    const attach = useRef<HTMLInputElement>(null);
    const name = useRef<InputRef>(null);
    const drop = useRef<HTMLButtonElement>(null);
    const dirty = !sameJob(draft, initial);
    const ask = useAdminConfirm();
    useLocalDraft(dirty || checking);
    const retained = (draft.current?.attachments ?? []).length - draft.removedIds.length;
    const count = draft.attachments.length + retained;
    function change(patch: Partial<JobDraft>) {
        setDraft((old) => ({ ...old, ...patch }));
        // 只清除当前字段的提示，较慢的 PDF 校验不能覆盖附件或作业名称的错误。
        setError((previous) => {
            if (previous?.field === 'name' && 'name' in patch) return undefined;
            if (previous?.field === 'pdf' && 'requirement' in patch) return undefined;
            if (previous?.field === 'extra' && ('attachments' in patch || 'removedIds' in patch)) return undefined;
            return previous;
        });
    }
    function choose(files: File[]) {
        if (!files.length) return;
        const problem = jobFileError(files);
        if (problem) {
            setError({ field: 'extra', message: problem });
            return;
        }
        if (files.length + count > assignmentFileLimits.attachments) {
            setError({ field: 'extra', message: '配套资料最多 5 份。' });
            return;
        }
        const added = [...draft.attachments, ...files];
        change({ attachments: added });
    }
    async function choosePdf(files: File[]) {
        if (!files.length) return;
        // 只等待最后一次选择的 PDF，文件头检查不阻塞配套资料的选择和拖放。
        const request = ++pdfRequest.current;
        if (files.length !== 1 || !/\.pdf$/i.test(files[0].name)) {
            setChecking(false);
            setError({ field: 'pdf', message: '请选择一份作业要求 PDF。' });
            return;
        }
        setChecking(true);
        try {
            const problem = await checkPdf(files[0]);
            if (request !== pdfRequest.current) return;
            if (problem) setError({ field: 'pdf', message: problem });
            else change({ requirement: files[0] });
        } finally {
            if (request === pdfRequest.current) setChecking(false);
        }
    }
    function cancelPdf() {
        pdfRequest.current++;
        setChecking(false);
        change({ requirement: undefined });
    }
    function accept() {
        if (checking || !dirty) return;
        if (!draft.name.trim()) {
            setError({ field: 'name', message: '请输入作业名称。' });
            name.current?.focus();
            return;
        }
        if (!draft.requirement && !draft.current) {
            setError({ field: 'pdf', message: '请选择作业要求 PDF。' });
            drop.current?.focus();
            return;
        }
        apply({ ...draft, name: draft.name.trim(), description: draft.description.trim() });
    }
    return (
        <AdminModal
            open
            destroyOnHidden
            width={670}
            title={adding ? '新增大作业' : '编辑大作业'}
            okText="应用修改"
            cancelText="取消"
            mask={{ closable: false }}
            okButtonProps={{ disabled: !dirty || checking }}
            onOk={accept}
            onCancel={async () => {
                if ((!dirty && !checking) || (await ask('放弃大作业修改？'))) close();
            }}
        >
            <div className="ce-fields ce-job-fields">
                <label>
                    <span className="admin-required">作业名称</span>
                    <Input
                        ref={name}
                        aria-label="作业名称"
                        required
                        maxLength={200}
                        aria-invalid={error?.field === 'name'}
                        aria-describedby={error?.field === 'name' ? errorId : undefined}
                        value={draft.name}
                        onChange={(e) => change({ name: e.target.value })}
                    />
                    {error?.field === 'name' && (
                        <small id={errorId} role="alert">
                            {error.message}
                        </small>
                    )}
                </label>
                <label>
                    文字要求
                    <Input.TextArea
                        aria-label="文字要求"
                        value={draft.description}
                        rows={4}
                        maxLength={10000}
                        onChange={(e) => change({ description: e.target.value })}
                    />
                </label>
                <input
                    hidden
                    type="file"
                    aria-label="要求 PDF"
                    aria-required={!draft.current}
                    accept=".pdf,application/pdf"
                    ref={requirement}
                    onChange={(e) => {
                        void choosePdf(Array.from(e.target.files ?? []));
                        e.target.value = '';
                    }}
                />
                <button
                    ref={drop}
                    type="button"
                    className="ce-drop ce-pdf"
                    aria-invalid={error?.field === 'pdf'}
                    aria-describedby={error?.field === 'pdf' ? errorId : undefined}
                    onClick={() => requirement.current?.click()}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                        e.preventDefault();
                        void choosePdf(Array.from(e.dataTransfer.files));
                    }}
                >
                    <UploadOutlined aria-hidden />
                    <span className={draft.current ? undefined : 'admin-required'}>要求 PDF</span>
                    <small>选择或拖放 PDF 文件</small>
                </button>
                {error?.field === 'pdf' && (
                    <small id={errorId} role="alert">
                        {error.message}
                    </small>
                )}
                {draft.requirement ? (
                    <div className="ce-row ce-pending-pdf">
                        <span>待上传：{draft.requirement.name}</span>
                        <Button type="link" onClick={cancelPdf}>
                            取消选择
                        </Button>
                    </div>
                ) : (
                    draft.current?.requirement_pdf && (
                        <span>要求文件：{draft.current.requirement_pdf.original_name}</span>
                    )
                )}
                <input
                    hidden
                    type="file"
                    aria-label="配套资料"
                    multiple
                    accept={extensions}
                    ref={attach}
                    onChange={(e) => {
                        choose(Array.from(e.target.files ?? []));
                        e.target.value = '';
                    }}
                />
                <button
                    type="button"
                    className="ce-drop ce-attachments"
                    aria-invalid={error?.field === 'extra'}
                    aria-describedby={error?.field === 'extra' ? errorId : undefined}
                    onClick={() => attach.current?.click()}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                        e.preventDefault();
                        choose(Array.from(e.dataTransfer.files));
                    }}
                >
                    <PlusOutlined aria-hidden />
                    添加附件 · {count}/5
                </button>
                {error?.field === 'extra' && (
                    <small id={errorId} role="alert">
                        {error.message}
                    </small>
                )}
                <small>单文件上限 10 MiB，配套资料最多 5 份。</small>
                {draft.current?.attachments.map((file) => {
                    const removed = draft.removedIds.includes(file.file_id);
                    return (
                        <div key={file.file_id} className="ce-row">
                            <span>
                                {removed ? '待移除：' : ''}
                                {file.original_name}
                            </span>
                            <Button
                                type="link"
                                autoInsertSpace={false}
                                danger={!removed}
                                onClick={() => {
                                    if (removed && count >= 5) {
                                        setError({ field: 'extra', message: '配套资料最多 5 份，请先移除其他资料。' });
                                        return;
                                    }
                                    change({
                                        removedIds: removed
                                            ? draft.removedIds.filter((id) => id !== file.file_id)
                                            : [...draft.removedIds, file.file_id],
                                    });
                                }}
                            >
                                {removed ? '恢复' : '移除'}
                            </Button>
                        </div>
                    );
                })}
                {draft.attachments.map((file, i) => (
                    <div className="ce-row" key={file.name + i}>
                        <span>待上传：{file.name}</span>
                        <Button
                            danger
                            type="link"
                            autoInsertSpace={false}
                            onClick={() => change({ attachments: draft.attachments.filter((_, j) => j !== i) })}
                        >
                            移除
                        </Button>
                    </div>
                ))}
            </div>
        </AdminModal>
    );
}
