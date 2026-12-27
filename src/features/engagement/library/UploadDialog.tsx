// 上传与编辑共用元数据表单，替换文件单独提交。
import { Button, Input, Checkbox, type InputRef } from 'antd';
import { CloudUploadOutlined } from '@ant-design/icons';
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { AdminModal } from '../../../shared/AdminModal';
import { usePageLeave } from '../../../shared/usePageLeave';
import { type LibraryFile, MAX_UPLOAD_BYTES, uploadLibraryFile, validLibraryFilename } from '../libraryFiles';
import { DiscardDialog } from './DiscardDialog';
import { DirectoryTree } from './FolderDialog';
import { errorText, formatSize, fileNames, readFiles } from './data';
import type { Folder } from './folders';

const limitText = '支持任意文件格式，单个文件须大于 0 B 且不超过 10 MiB';

// 上传区直接接收文件，编辑区由独立按钮触发隐藏文件框。
export function FileInput({
    inputRef,
    pick,
    label,
    disabled,
    invalid,
    errorId,
    required,
}: {
    inputRef?: RefObject<HTMLInputElement | null>;
    pick: (f: File, error?: string) => void;
    label: string;
    invalid?: boolean;
    errorId?: string;
    required?: boolean;
    disabled: boolean;
}) {
    return (
        <input
            ref={inputRef}
            hidden={!!inputRef}
            className="zl-file"
            type="file"
            required={required}
            aria-required={required}
            aria-describedby={invalid ? errorId : undefined}
            aria-invalid={invalid}
            aria-label={label}
            disabled={disabled}
            onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                const reason = !file.size
                    ? '文件为空，请重新选择。'
                    : file.size > MAX_UPLOAD_BYTES
                      ? '文件超过 10 MiB，请重新选择。'
                      : !validLibraryFilename(file.name)
                        ? '文件名无效，请重新选择。'
                        : '';
                pick(file, reason || undefined);
            }}
        />
    );
}

type Fields = { title: string; path: Folder[]; description: string };
// 编辑时直接聚焦标题，上传时仍由选文件流程负责初始化。
export function Metadata({
    fields,
    set,
    disabled,
    upload = false,
    titleError = false,
    onSubmit,
    children,
}: {
    fields: Fields;
    set: (fields: Fields) => void;
    disabled: boolean;
    upload?: boolean;
    titleError?: boolean;
    onSubmit?: () => void;
    children?: ReactNode;
}) {
    const missingTitle = upload ? titleError : !fields.title.trim();
    const titleErrorId = useId();
    const input = useRef<InputRef>(null);
    useEffect(() => {
        if (titleError) input.current?.focus();
    }, [titleError]);
    return (
        <>
            <label className="zl-field">
                <span className="zl-required">资料标题</span>
                <Input
                    ref={input}
                    onPressEnter={(e) => {
                        if (!e.nativeEvent.isComposing) onSubmit?.();
                    }}
                    aria-label="资料标题"
                    autoFocus={!upload}
                    aria-invalid={missingTitle}
                    aria-describedby={missingTitle ? titleErrorId : undefined}
                    required
                    maxLength={255}
                    disabled={disabled}
                    value={fields.title}
                    placeholder={upload ? '选择文件后自动填写，可重命名' : '请输入资料标题'}
                    onChange={(e) => set({ ...fields, title: e.target.value })}
                />
                {missingTitle && (
                    <span id={titleErrorId} className="zl-title-error" role="alert">
                        请输入资料标题
                    </span>
                )}
            </label>
            <DirectoryTree disabled={disabled} value={fields.path} onChange={(path) => set({ ...fields, path })} />
            {children}
            <label className="zl-field">
                <span>资料说明（选填）</span>
                <Input.TextArea
                    aria-label="资料说明（选填）"
                    maxLength={2000}
                    rows={2}
                    value={fields.description}
                    disabled={disabled}
                    placeholder={upload ? undefined : '填写资料说明'}
                    onChange={(e) => set({ ...fields, description: e.target.value })}
                />
            </label>
        </>
    );
}

// 只查询目标位置的文件，标题与原名分别参与预检。
export function UploadDialog({
    path,
    close,
    done,
}: {
    path: Folder[];
    close: () => void;
    done: (path: Folder[], saved: LibraryFile) => void;
}) {
    const [fields, set] = useState<Fields>({ title: '', description: '', path });
    const [file, pick] = useState<File>();
    const [busy, lock] = useState(false),
        [uncertain, hold] = useState(false);
    const [issue, show] = useState('');
    const [fileIssue, setFileIssue] = useState('');
    const errorId = useId();
    const picker = useRef<HTMLLabelElement>(null);
    const [conflict, setConflict] = useState<Set<string>>();
    const [confirmed, allow] = useState(false);
    const [discarding, setDiscarding] = useState(false);
    const target = fields.path.at(-1)?.folder_id ?? null;
    const [dirty, touch] = useState(false);
    const [titleError, setTitleError] = useState(false);
    usePageLeave(dirty, busy);
    useEffect(() => {
        if (!file || fileIssue) return;
        const ctrl = new AbortController();
        void readFiles(target, ctrl.signal)
            .then((rows) => {
                if (!ctrl.signal.aborted) setConflict(fileNames(rows));
            })
            .catch((e) => {
                if (!ctrl.signal.aborted) show(errorText(e));
            });
        return () => ctrl.abort();
    }, [target, file, fileIssue]);
    const title = fields.title.trim();
    const lookup = (fields.title || file?.name || '').trim().toLowerCase();
    const duplicate = !!file && !fileIssue && !!conflict?.has(lookup);
    const blocked = uncertain || !!fileIssue || (duplicate && !confirmed);
    async function submit() {
        if (busy || blocked || discarding) return;
        if (!file) {
            setFileIssue('请先选择本机文件。');
            picker.current?.querySelector('input')?.focus();
            return;
        }
        if (!title) {
            setTitleError(true);
            return;
        }
        lock(true);
        try {
            const names = fileNames(await readFiles(target));
            if (names.has(lookup) && !confirmed) {
                setConflict(names);
                return;
            }
            const result = await uploadLibraryFile(file, {
                purpose: 'general',
                folder_id: target,
                title,
                description: fields.description.trim(),
            });
            if (result.state !== 'confirmed') {
                hold(true);
                show('上传结果未确认，请关闭后刷新列表核对，避免重复上传。');
                return;
            }
            done(fields.path, result.file);
        } catch (e) {
            show(errorText(e));
        } finally {
            lock(false);
        }
    }
    return (
        <AdminModal
            mask={{ closable: false }}
            open
            className="zl-dialog zl-upload-dialog"
            title="上传文件"
            width={640}
            okText="确认上传"
            cancelText="取消"
            onCancel={() => {
                if (busy) return;
                if (!dirty || uncertain) close();
                else setDiscarding(true);
            }}
            confirmLoading={busy}
            cancelButtonProps={{ disabled: busy }}
            onOk={submit}
            okButtonProps={{
                className: 'admin-primary-gradient',
                disabled: blocked,
            }}
        >
            <div className="zl-fields">
                <label className="zl-upload" ref={picker}>
                    <CloudUploadOutlined />
                    <span className="zl-required">{file ? file.name : '点击选择本机文件'}</span>
                    <span>{limitText}</span>
                    <FileInput
                        disabled={busy || uncertain}
                        label="本机文件"
                        errorId={errorId}
                        required
                        invalid={!!fileIssue}
                        pick={(f, error) => {
                            touch(true);
                            setTitleError(false);
                            setFileIssue(error ?? '');
                            show('');
                            allow(false);
                            setConflict(undefined);
                            pick(f);
                            set({
                                ...fields,
                                title: fields.title && fields.title !== file?.name ? fields.title : f.name,
                            });
                        }}
                    />
                </label>
                {file && (
                    <div className="zl-pick-actions">
                        <span>{formatSize(file.size)} · 本地待上传</span>
                        <Button
                            disabled={busy || uncertain}
                            onClick={() => {
                                setTitleError(false);
                                pick(undefined);
                                setFileIssue('');
                                setConflict(undefined);
                                allow(false);
                                set({ ...fields, title: fields.title === file.name ? '' : fields.title });
                                show('');
                            }}
                        >
                            移除文件
                        </Button>
                    </div>
                )}
                {fileIssue && (
                    <div id={errorId} className="zl-file-error" role="alert">
                        {fileIssue}
                    </div>
                )}
                <Metadata
                    upload
                    titleError={titleError}
                    onSubmit={submit}
                    fields={fields}
                    disabled={busy || uncertain}
                    set={(next) => {
                        touch(true);
                        if (next.title !== fields.title || next.path !== fields.path) {
                            allow(false);
                            setTitleError(false);
                        }
                        set(next);
                        show('');
                    }}
                >
                    {duplicate && (
                        <div className="zl-duplicate">
                            当前目录有同名标题或原文件名。请修改标题或保留两份，已有资料不会被覆盖。
                            <Checkbox
                                checked={confirmed}
                                disabled={busy || uncertain}
                                onChange={(e) => {
                                    allow(e.target.checked);
                                    show('');
                                }}
                            >
                                保留两份
                            </Checkbox>
                        </div>
                    )}
                </Metadata>
                {issue && <div role="alert">{issue}</div>}
            </div>
            {discarding && <DiscardDialog cancel={() => setDiscarding(false)} discard={close} />}
        </AdminModal>
    );
}
