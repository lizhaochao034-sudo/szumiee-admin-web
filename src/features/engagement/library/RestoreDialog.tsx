// 还原默认回原目录，统一指定位置或逐项解决目录缺失与名称冲突。
import { Button, Input, Radio } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { AdminModal } from '../../../shared/AdminModal';
import { usePageLeave } from '../../../shared/usePageLeave';
import { DirectoryTree } from './FolderDialog';
import { copyTitle, errorText, fileNames, fullPath, nameOf, readFiles, readFolders } from './data';
import type { Folder } from './folders';
import type { Removed, RestoreItem } from './recycle';

type Destination = { folders: Set<string>; files: Set<string> };

// 按目标目录去重读取同级名称，同一批次的项目之间也不能互相覆盖。
export function RestoreDialog({
    items,
    batch,
    close,
    save,
}: {
    items: Removed[];
    batch: boolean;
    close: () => void;
    save: (data: RestoreItem[]) => Promise<void>;
}) {
    const [unified, toggle] = useState(false);
    const [common, choose] = useState<Folder[]>();
    const [paths, setPath] = useState<Record<string, Folder[]>>({});
    const [names, rename] = useState<Record<string, string>>({});
    const [issue, show] = useState(''),
        [busy, lock] = useState(false);
    usePageLeave(false, busy);
    const targets = useMemo(
        () => items.map((x) => (unified ? common : (paths[x.id] ?? x.path))),
        [items, unified, common, paths],
    );
    const [state, set] = useState<{ targets: typeof targets; existing: Map<string, Destination> }>();
    useEffect(() => {
        const ctrl = new AbortController();
        const ids = new Set(targets.flatMap((path) => (path ? [path.at(-1)?.folder_id ?? ''] : [])));
        async function inspect() {
            const existing = new Map<string, Destination>();
            for (const id of ids) {
                const [dirs, files] = await Promise.all([
                    readFolders(id || null, ctrl.signal),
                    readFiles(id || null, ctrl.signal),
                ]);
                existing.set(id, { folders: new Set(dirs.map((x) => x.name.toLowerCase())), files: fileNames(files) });
            }
            if (!ctrl.signal.aborted) set({ targets, existing });
        }
        void inspect().catch((e) => {
            if (!ctrl.signal.aborted) show(errorText(e));
        });
        return () => ctrl.abort();
    }, [targets]);
    const groups = new Map<string, Set<string>>();
    const rows = items.map((x, i) => {
        const folder = 'name' in x.item;
        const path = targets[i],
            id = path?.at(-1)?.folder_id ?? '';
        const type = folder ? 'folders' : 'files';
        const key = type + id;
        const set = groups.get(key) ?? new Set(state?.existing.get(id)?.[type]);
        groups.set(key, set);
        const title = (names[x.id] ?? nameOf(x.item)).trim();
        const reason = !path
            ? unified
                ? '请选择还原位置。'
                : '原目录已删除，请选择还原位置。'
            : !title
              ? '请输入名称。'
              : folder && title.includes('/')
                ? '文件夹名称不能包含 /。'
                : set.has(title.toLowerCase())
                  ? '目标目录已有同名项目。'
                  : '';
        const suggestion = !folder && set.has(title.toLowerCase()) ? copyTitle(title, set) : '';
        if (!reason) set.add(title.toLowerCase());
        return { x, path, reason, title, suggestion };
    });
    const valid = rows.flatMap(({ x, path, title, reason }) => (path && !reason ? [{ id: x.id, path, title }] : []));
    const left = rows.length - valid.length;
    async function restore() {
        if (state?.targets !== targets || !valid.length || busy) return;
        lock(true);
        try {
            await save(valid);
        } catch (e) {
            show(errorText(e));
            lock(false);
        }
    }
    return (
        <AdminModal
            mask={{ closable: false }}
            open
            title={batch ? '批量还原' : '还原资料'}
            width={620}
            className="zl-dialog"
            okText={left && valid.length ? '先还原 ' + valid.length + ' 项' : '确认还原'}
            onOk={restore}
            cancelText="取消"
            okButtonProps={{
                disabled: state?.targets !== targets || !valid.length,
                className: 'admin-primary-gradient',
            }}
            onCancel={() => {
                if (!busy) close();
            }}
            cancelButtonProps={{ disabled: busy }}
            confirmLoading={busy}
        >
            <div className="zl-fields">
                {batch && (
                    <Radio.Group
                        value={unified}
                        disabled={busy}
                        onChange={(e) => {
                            toggle(e.target.value);
                            show('');
                        }}
                    >
                        <Radio value={false}>分别还原到原目录</Radio>
                        <Radio value>统一指定位置</Radio>
                    </Radio.Group>
                )}
                {unified && <DirectoryTree label="还原位置" value={common} onChange={choose} disabled={busy} />}
                {rows.map(({ x, path, reason, suggestion }) => (
                    <div className="zl-fields" key={x.id}>
                        <strong>{nameOf(x.item)}</strong>
                        <span>原位置：{x.original}</span>
                        {!unified && (!batch || !x.path || reason || paths[x.id]) && (
                            <DirectoryTree
                                disabled={busy}
                                label="还原位置"
                                value={path ?? undefined}
                                onChange={(p) => {
                                    show('');
                                    setPath({ ...paths, [x.id]: p });
                                }}
                            />
                        )}
                        {unified && common && <span>{fullPath(common)}</span>}
                        {reason && <div role="alert">{reason}</div>}
                        {(suggestion || reason || names[x.id] != null || !batch) && (
                            <label className="zl-field">
                                还原名称
                                <Input
                                    disabled={busy}
                                    value={names[x.id] ?? nameOf(x.item)}
                                    onChange={(e) => rename({ ...names, [x.id]: e.target.value })}
                                />
                            </label>
                        )}
                        {suggestion && (
                            <Button onClick={() => rename({ ...names, [x.id]: suggestion })}>保留两份</Button>
                        )}
                    </div>
                ))}
                {batch && (
                    <div>
                        可还原 {valid.length} 项，待处理 {left} 项。
                    </div>
                )}
                {issue && <div role="alert">{issue}</div>}
            </div>
        </AdminModal>
    );
}
