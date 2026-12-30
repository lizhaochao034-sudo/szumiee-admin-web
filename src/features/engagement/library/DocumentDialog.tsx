// 资料详情、编辑与文件替换。内容版本和资料信息分别保存。
import { App, Button } from 'antd';
import { ArrowLeftOutlined, DownloadOutlined, EditOutlined, ReloadOutlined, SwapOutlined } from '@ant-design/icons';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AdminModal } from '../../../shared/AdminModal';
import { usePageLeave } from '../../../shared/usePageLeave';
import {
    type LibraryFile,
    readLibraryImage,
    refreshLibraryFile,
    uploadLibraryFile,
    downloadLibraryFile,
} from '../libraryFiles';
import { type Folder, readFolderPath } from './folders';
import { fullPath, formatSize, errorText, updateMetadata, readFiles, fileNames, referenceName } from './data';
import { FileGlyph } from './Rows';
import { DiscardDialog } from './DiscardDialog';
import { FileInput, Metadata } from './UploadDialog';

function FileCard({
    file,
    editing = false,
    children,
}: {
    file: LibraryFile | File;
    editing?: boolean;
    children?: ReactNode;
}) {
    const saved = 'filename' in file;
    const filename = saved ? file.filename : file.name;
    const bytes = saved ? file.size_bytes : file.size;
    return (
        <div className="zl-card">
            <FileGlyph item={{ filename }} />
            <div>
                <strong>{saved && !editing ? file.title : filename}</strong>
                <small>
                    {filename.includes('.') ? filename.split('.').at(-1)?.toUpperCase() + ' 文件' : '文件'} ·{' '}
                    {formatSize(bytes)}
                    {saved &&
                        (editing || file.title === filename) &&
                        file.content_version != null &&
                        ' · V' + file.content_version}
                </small>
            </div>
            {children}
        </div>
    );
}

function Preview({ file }: { file: LibraryFile }) {
    const [preview, setPreview] = useState('');
    useEffect(() => {
        const controller = new AbortController();
        let url = '';
        async function load() {
            try {
                const blob = await readLibraryImage(file, controller.signal);
                if (controller.signal.aborted) return;
                url = URL.createObjectURL(blob);
                const image = new Image();
                image.src = url;
                await image.decode();
                if (!controller.signal.aborted) setPreview(url);
            } catch {
                if (!controller.signal.aborted) setPreview('failed');
            }
        }
        void load();
        return () => {
            controller.abort();
            if (url) URL.revokeObjectURL(url);
        };
    }, [file]);
    return (
        <section>
            <h3>图片预览</h3>
            {preview === 'failed' ? (
                <div role="alert">图片预览失败，请刷新后重试。</div>
            ) : preview ? (
                <div className="zl-media">
                    <img src={preview} alt={file.title + ' 预览'} />
                </div>
            ) : (
                <span>加载中…</span>
            )}
        </section>
    );
}

function Details({
    file,
    path,
    refresh,
    expanded,
    toggle,
}: {
    file: LibraryFile;
    path: Folder[];
    refresh: () => void;
    expanded: boolean;
    toggle: (next: boolean) => void;
}) {
    const uses = file.course_usages;
    const others = file.references.filter(
        (ref) => ref.kind !== 'course' || !uses?.some((use) => use.course_id === ref.target_id),
    );
    return (
        <div className="zl-read">
            <FileCard file={file}>
                <Button icon={<ReloadOutlined />} onClick={refresh}>
                    刷新
                </Button>
            </FileCard>
            <section>
                <h3>基本信息</h3>
                <dl>
                    <dt>原文件名</dt>
                    <dd>{file.filename}</dd>
                    <dt>所在位置</dt>
                    <dd>{fullPath(path)}</dd>
                    <dt>内容版本</dt>
                    <dd>{file.content_version == null ? '—' : 'V' + file.content_version}</dd>
                    <dt>更新日期</dt>
                    <dd>{file.updated_at?.slice(0, 10) ?? '—'}</dd>
                    <dt>资料说明</dt>
                    <dd>{file.description || '暂无说明'}</dd>
                </dl>
            </section>
            {['image/png', 'image/jpeg', 'image/webp'].includes(file.media_type) && <Preview file={file} />}
            <section>
                <h3>关联及使用情况</h3>
                {!uses ? (
                    <div className="zl-no-usage">课程使用记录暂不可用</div>
                ) : uses.length ? (
                    <div className="zl-usages">
                        <table>
                            <thead>
                                <tr>
                                    <th>所属学习路线</th>
                                    <th>关联课程</th>
                                    <th>使用位置</th>
                                    <th>使用版本</th>
                                </tr>
                            </thead>
                            <tbody>
                                {uses.slice(0, expanded ? uses.length : 2).map((x, i) => (
                                    <tr key={i}>
                                        <td>待接入</td>
                                        <td>
                                            {x.course_name}
                                            <small>
                                                {x.source === 'draft'
                                                    ? '课程草稿'
                                                    : x.course_version_number == null
                                                      ? '已发布课程'
                                                      : '已发布 · 第 ' + x.course_version_number + ' 版'}
                                            </small>
                                        </td>
                                        <td>{x.chapter_name || '课程公共资料'}</td>
                                        <td>{x.content_version == null ? '—' : 'V' + x.content_version}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                ) : (
                    <div className="zl-no-usage">暂未关联课程</div>
                )}
                {uses && uses.length > 2 && (
                    <Button
                        type="link"
                        className="zl-toggle-usage"
                        aria-expanded={expanded}
                        onClick={() => toggle(!expanded)}
                    >
                        {expanded ? '收起' : '展开其余 ' + (uses.length - 2) + ' 条'}
                    </Button>
                )}
                {others.length > 0 && (
                    <p className="zl-references">
                        其他业务引用 · {others.map((x) => referenceName(x.kind, 'detail')).join('、')}
                    </p>
                )}
            </section>
        </div>
    );
}

type Props = {
    initial: LibraryFile;
    canWrite: boolean;
    close: () => void;
    changed: () => void;
    relocated: (target: Folder[], file: LibraryFile) => void;
    remove: (file: LibraryFile, dirty: boolean) => void;
};

// 读取失败可重试。切换状态、关闭弹窗或离开页面时取消旧读取。
export function DocumentDialog({ initial, canWrite, close, changed, relocated, remove }: Props) {
    const [rev, readAgain] = useState(0);
    const [current, setCurrent] = useState<{ file: LibraryFile; path: Folder[] }>();
    const [edit, editing] = useState(false);
    const [expanded, toggle] = useState(false);
    const content = useRef<HTMLDivElement>(null);
    const detailTop = useRef(0);

    // 详情与编辑共用一个弹窗滚动容器。编辑从头开始，返回时恢复详情阅读位置。
    useLayoutEffect(() => {
        const body = content.current?.closest('.ant-modal-body');
        if (body) body.scrollTop = edit ? 0 : detailTop.current;
    }, [edit]);
    const [fields, set] = useState({ title: '', description: '', path: [] as Folder[] });
    const chooser = useRef<HTMLInputElement>(null);
    const [candidate, pick] = useState<{ file: File; error?: string }>();
    const [confirming, confirmReplacement] = useState(false);
    const replacement = candidate?.file;
    const [pendingExit, requestExit] = useState<'details' | 'close'>();
    const [busy, lock] = useState(false),
        [uncertain, hold] = useState(false);
    const [issue, show] = useState('');
    const { message } = App.useApp();
    const [matching, setMatching] = useState<File>();
    const file = current?.file;
    const folder_id = fields.path.at(-1)?.folder_id ?? null;
    const dirty =
        !!file &&
        edit &&
        (file.title !== fields.title.trim() ||
            folder_id !== file.folder_id ||
            fields.description.trim() !== (file.description ?? ''));
    usePageLeave(!!dirty || !!replacement, busy);
    const sameName =
        !!replacement && !candidate?.error && (replacement.name === file?.filename || matching === replacement);
    useEffect(() => {
        if (!file || !replacement || candidate?.error || file.filename === replacement.name) return;
        const ctrl = new AbortController();
        void readFiles(file.folder_id, ctrl.signal)
            .then((files) => {
                if (ctrl.signal.aborted) return;
                const siblings = files.filter((f) => f.file_id !== file.file_id);
                if (fileNames(siblings).has(replacement.name.trim().toLowerCase())) setMatching(replacement);
            })
            .catch((e) => {
                if (!ctrl.signal.aborted) show(errorText(e));
            });
        return () => ctrl.abort();
    }, [file, replacement, candidate?.error]);
    useEffect(() => {
        const ctrl = new AbortController();
        async function load() {
            try {
                const detail = await refreshLibraryFile(initial, ctrl.signal);
                const path = await readFolderPath(detail.folder_id, ctrl.signal);
                if (!ctrl.signal.aborted) {
                    setCurrent({ file: detail, path });
                    if (rev) void message.success('资料已刷新');
                }
            } catch (e) {
                if (!ctrl.signal.aborted) show(errorText(e));
            }
        }
        void load();
        return () => ctrl.abort();
    }, [initial, rev, message]);
    function refresh() {
        setCurrent(undefined);
        show('');
        hold(false);
        readAgain((r) => r + 1);
    }
    function leave(exit: boolean) {
        if (busy) return;
        if (dirty || replacement) {
            requestExit(exit ? 'close' : 'details');
            return;
        }
        finishLeave(exit);
    }

    function finishLeave(exit: boolean) {
        requestExit(undefined);
        if (exit) close();
        else {
            editing(false);
            show('');
            pick(undefined);
            setMatching(undefined);
            if (uncertain) refresh();
        }
    }
    async function run(job: () => Promise<void>) {
        if (busy) return;
        lock(true);
        show('');

        try {
            await job();
        } catch (e) {
            show(errorText(e));
        } finally {
            lock(false);
        }
    }
    async function save() {
        if (!file || !dirty || !fields.title.trim()) return;
        const title = fields.title.trim();
        if (title !== file.title || folder_id !== file.folder_id) {
            const others = (await readFiles(folder_id)).filter((x) => x.file_id !== file.file_id);
            if (fileNames(others).has(title.toLowerCase())) throw new Error('已有同名资料，请修改标题。');
        }
        const saved = await updateMetadata(file, folder_id, title, fields.description.trim() || null);
        setCurrent({ file: { ...file, ...saved }, path: fields.path });
        // 信息保存只更新元数据。候选文件仍由管理员单独确认替换。
        if (!replacement) editing(false);
        void message.success('资料信息已保存');
        if (saved.folder_id !== file.folder_id) relocated(fields.path, saved);
        else changed();
    }
    async function replace() {
        if (!file || !current || !replacement || candidate?.error) return;
        const status = await uploadLibraryFile(replacement, { original: file });
        if (status.state !== 'confirmed') {
            hold(true);
            throw new Error(status.state === 'conflict' ? status.message : '替换结果未确认，请返回详情刷新后核对。');
        }
        const saved = { ...file, ...status.file };
        setCurrent({ ...current, file: saved });
        pick(undefined);
        setMatching(undefined);
        changed();
        try {
            const verified = await refreshLibraryFile(saved);
            setCurrent({ ...current, file: verified });
            void message.success('文件内容已替换');
        } catch {
            show('文件内容已替换，详情读取失败，请返回详情刷新核对。');
        }
    }
    const disabled = busy || uncertain;
    return (
        <AdminModal
            mask={{ closable: false }}
            open
            className="zl-dialog zl-document"
            width={edit ? 600 : 720}
            title={edit ? '编辑资料' : '资料详情'}
            onCancel={() => leave(!edit)}
            footer={
                edit ? (
                    <>
                        <Button icon={<ArrowLeftOutlined />} disabled={busy} onClick={() => leave(false)}>
                            返回详情
                        </Button>
                        <Button danger disabled={disabled} onClick={() => file && remove(file, dirty || !!replacement)}>
                            删除
                        </Button>
                        <Button
                            type="primary"
                            className="admin-primary-gradient"
                            disabled={!dirty || !fields.title.trim() || disabled}
                            onClick={() => run(save)}
                        >
                            保存
                        </Button>
                    </>
                ) : (
                    <>
                        <Button disabled={busy} onClick={close}>
                            关闭
                        </Button>
                        <Button
                            icon={<EditOutlined />}
                            disabled={!canWrite || !current || busy}
                            onClick={() => {
                                if (current) {
                                    set({
                                        title: current.file.title,
                                        path: current.path,
                                        description: current.file.description ?? '',
                                    });
                                    detailTop.current = content.current?.closest('.ant-modal-body')?.scrollTop ?? 0;
                                    editing(true);
                                    show('');
                                }
                            }}
                        >
                            编辑资料
                        </Button>
                        <Button
                            type="primary"
                            className="admin-primary-gradient"
                            icon={<DownloadOutlined />}
                            disabled={!file || busy}
                            onClick={() => file && run(() => downloadLibraryFile(file))}
                        >
                            下载文件
                        </Button>
                    </>
                )
            }
        >
            <div ref={content}>
                {current && file ? (
                    edit ? (
                        <div className="zl-fields">
                            <Metadata fields={fields} set={set} disabled={disabled} />
                            <div className="zl-field zl-file-content">
                                <h3>文件内容</h3>
                                <span className="zl-muted">
                                    支持任意文件格式，单个文件须大于 0 B 且不超过 10 MiB。替换会创建新版本。
                                </span>
                                <FileCard file={file} editing>
                                    <Button
                                        icon={<SwapOutlined />}
                                        disabled={disabled}
                                        onClick={() => chooser.current?.click()}
                                    >
                                        {replacement ? '重新选择' : '替换文件'}
                                    </Button>
                                    <FileInput
                                        disabled={disabled}
                                        inputRef={chooser}
                                        label={replacement ? '重新选择' : '替换文件'}
                                        pick={(next, error) => {
                                            setMatching(undefined);
                                            pick({ file: next, error });
                                            show('');
                                        }}
                                    />
                                </FileCard>
                                {replacement && (
                                    <div className="zl-pending-file">
                                        <FileCard file={replacement} />
                                        {candidate?.error && <span role="alert">{candidate.error}</span>}
                                        {sameName && <small>文件名与已有资料相同，请核对内容后再替换。</small>}
                                        <div className="zl-replace-actions">
                                            <Button
                                                disabled={busy}
                                                onClick={() => {
                                                    pick(undefined);
                                                    setMatching(undefined);
                                                    show('');
                                                }}
                                            >
                                                取消替换
                                            </Button>
                                            <Button
                                                danger
                                                disabled={disabled || !!candidate?.error}
                                                onClick={() => confirmReplacement(true)}
                                            >
                                                确认替换
                                            </Button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    ) : (
                        <Details
                            file={file}
                            path={current.path}
                            refresh={refresh}
                            expanded={expanded}
                            toggle={toggle}
                        />
                    )
                ) : issue ? (
                    <Button onClick={refresh}>刷新</Button>
                ) : (
                    '加载中…'
                )}
            </div>
            {issue && <div role="alert">{issue}</div>}
            {confirming && file && replacement && (
                <AdminModal
                    mask={{ closable: false }}
                    open
                    className="zl-dialog zl-swap-confirm"
                    width={420}
                    title="替换文件内容？"
                    okType="default"
                    okText="确认替换"
                    cancelText="取消"
                    okButtonProps={{ danger: true, disabled: disabled || !!candidate?.error }}
                    onCancel={() => confirmReplacement(false)}
                    onOk={() => {
                        confirmReplacement(false);
                        void run(replace);
                    }}
                >
                    <div className="zl-swap-summary">
                        <p>
                            原文件　{file.filename} · {formatSize(file.size_bytes)}
                        </p>
                        <p>
                            新文件　{replacement.name} · {formatSize(replacement.size)}
                        </p>
                        <p>确认后将生成内容版本 V{file.content_version + 1}，未保存的资料信息保持不变。</p>
                    </div>
                </AdminModal>
            )}
            {pendingExit && (
                <DiscardDialog
                    editing
                    cancel={() => requestExit(undefined)}
                    discard={() => finishLeave(pendingExit === 'close')}
                />
            )}
        </AdminModal>
    );
}
