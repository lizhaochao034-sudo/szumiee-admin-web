// 新建、移动、还原共用单选目录树。仅加载展开的层次，阻止向自身及后代移动。
import { TreeSelect, Input, type InputRef } from 'antd';
import { CheckOutlined, FolderFilled, FolderOpenFilled } from '@ant-design/icons';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { AdminModal } from '../../../shared/AdminModal';
import { DiscardDialog } from './DiscardDialog';
import { usePageLeave } from '../../../shared/usePageLeave';
import { FolderNameError, fullPath, saveDirectory } from './data';
import { readFolders, errorText } from './data';
import type { Folder } from './folders';

type Branch = { key: string; value: string; label: string; title: ReactNode; isLeaf: boolean; children?: Branch[] };
const rootKey = 'root';

export function DirectoryTree({
    value,
    onChange,
    exclude = [],
    label = '保存位置',
    disabled = false,
    required = false,
}: {
    value?: Folder[];
    onChange: (path: Folder[]) => void;
    exclude?: string[];
    label?: string;
    disabled?: boolean;
    required?: boolean;
}) {
    const current = value?.at(-1)?.folder_id ?? (value ? rootKey : undefined);
    const [expanded, expand] = useState<string[]>([rootKey, ...(value ?? []).map((x) => x.folder_id)]);
    const [levels, setLevels] = useState<Record<string, Folder[]>>({});
    const [issue, show] = useState('');
    const lifetime = useRef<AbortController | null>(null);
    useEffect(() => {
        const controller = new AbortController();
        lifetime.current = controller;
        return () => controller.abort();
    }, []);
    async function load(key: string) {
        const signal = lifetime.current?.signal;
        try {
            const folders = await readFolders(key === rootKey ? null : key, signal);
            if (!signal?.aborted) {
                show('');
                setLevels((old) => ({ ...old, [key]: folders }));
            }
        } catch (e) {
            if (!signal?.aborted) show(errorText(e));
        }
    }
    const paths = new Map<string, Folder[]>();
    function branch(path: Folder[]): Branch {
        const item = path.at(-1),
            key = item?.folder_id ?? rootKey;
        paths.set(key, path);
        const onSelectedPath = path.every((entry, i) => entry.folder_id === value?.[i]?.folder_id);
        const child = onSelectedPath ? value?.[path.length] : undefined;
        const next = levels[key] ?? (child ? [child] : undefined);
        const Icon = expanded.includes(key) ? FolderOpenFilled : FolderFilled;
        const children = next
            ?.filter((x) => !exclude.includes(x.folder_id) && !path.some((f) => f.folder_id === x.folder_id))
            .map((x) => branch([...path, x]));
        return {
            key,
            value: key,
            label: fullPath(path),
            title: (
                <span className="zl-tree-label" title={fullPath(path)}>
                    <Icon />
                    <span>{item?.name ?? '全部资料'}</span>
                    {current === key && <CheckOutlined />}
                </span>
            ),
            children,
            isLeaf: next ? !children?.length : item?.child_folder_count === 0,
        };
    }
    return (
        <div className="zl-field">
            <span className={required ? 'zl-required' : undefined}>{label}</span>
            <TreeSelect
                aria-label={label}
                aria-required={required}
                popupAlign={{ offset: [0, 6] }}
                classNames={{ popup: { root: 'zl-tree-popup' } }}
                disabled={disabled}
                placeholder="请选择文件夹"
                value={current}
                treeNodeLabelProp="label"
                treeData={[branch([])]}
                treeExpandedKeys={expanded}
                onTreeExpand={(keys) => expand(keys.map(String))}
                onOpenChange={(open) => {
                    if (open) for (const key of expanded) if (!levels[key]) void load(key);
                }}
                loadData={(node) => load(String(node.key))}
                listHeight={264}
                virtual={false}
                onChange={(key: string) => {
                    const path = paths.get(key);
                    if (path) onChange(path);
                }}
            />
            {issue && <span role="alert">{issue}</span>}
        </div>
    );
}

// 确认放弃草稿后退出，提交期间保护重复写入。
export function FolderDialog({
    path,
    folder,
    close,
    done,
}: {
    path: Folder[];
    folder?: Folder;
    close: () => void;
    done: (path: Folder[], saved: Folder) => void;
}) {
    const [name, setName] = useState(folder?.name ?? '');
    const [target, setTarget] = useState(path);
    const [busy, lock] = useState(false);
    const [issue, show] = useState('');
    const [nameIssue, setNameIssue] = useState('');
    const nameField = useRef<InputRef>(null);
    const errorId = useId();
    const [discarding, setDiscarding] = useState(false);
    const [touched, touch] = useState(false);
    const dirty = name !== (folder?.name ?? '') || target.at(-1)?.folder_id !== path.at(-1)?.folder_id;
    usePageLeave(touched, busy);
    useEffect(() => {
        if (!busy && nameIssue) nameField.current?.focus();
    }, [busy, nameIssue]);

    async function save() {
        if (busy) return;
        if (folder && !dirty) return close();
        lock(true);
        try {
            const saved = await saveDirectory(target, name.trim(), folder);
            done(target, saved);
        } catch (error) {
            if (error instanceof FolderNameError) setNameIssue(error.message);
            else show(errorText(error));
        } finally {
            lock(false);
        }
    }
    return (
        <AdminModal
            mask={{ closable: false }}
            open
            className="zl-dialog zl-folder-dialog"
            width={540}
            title={folder ? '编辑文件夹' : '新建文件夹'}
            okText={folder ? '保存' : '创建'}
            cancelText="取消"
            onOk={save}
            confirmLoading={busy}
            okButtonProps={{ className: 'admin-primary-gradient' }}
            cancelButtonProps={{ disabled: busy }}
            onCancel={() => {
                if (busy) return;
                if (touched) setDiscarding(true);
                else close();
            }}
        >
            <div className="zl-fields">
                <label className="zl-field">
                    <span className="zl-required">文件夹名称</span>
                    <Input
                        ref={nameField}
                        aria-label="文件夹名称"
                        required
                        aria-invalid={!!nameIssue}
                        aria-describedby={nameIssue ? errorId : undefined}
                        placeholder="请输入文件夹名称"
                        maxLength={128}
                        value={name}
                        onPressEnter={(e) => {
                            if (!e.nativeEvent.isComposing && !discarding) void save();
                        }}
                        disabled={busy}
                        onChange={(e) => {
                            touch(true);
                            setName(e.target.value);
                            setNameIssue('');
                            show('');
                        }}
                    />
                    {nameIssue && (
                        <span id={errorId} role="alert">
                            {nameIssue}
                        </span>
                    )}
                </label>
                <DirectoryTree
                    disabled={busy}
                    value={target}
                    onChange={(x) => {
                        touch(true);
                        setTarget(x);
                        setNameIssue('');
                        show('');
                    }}
                    exclude={folder ? [folder.folder_id] : []}
                />
                {issue && <div role="alert">{issue}</div>}
            </div>
            {discarding && <DiscardDialog cancel={() => setDiscarding(false)} discard={close} />}
        </AdminModal>
    );
}
