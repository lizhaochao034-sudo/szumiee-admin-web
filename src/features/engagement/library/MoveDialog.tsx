// 多选移动按单项契约写入，各自携带版本。目标下同名文件不覆盖。
import { Button, Input } from 'antd';
import { useEffect, useState } from 'react';
import { AdminModal } from '../../../shared/AdminModal';
import { usePageLeave } from '../../../shared/usePageLeave';
import { DirectoryTree } from './FolderDialog';
import { BatchInventory, FileGlyph } from './Rows';
import { useParentPaths } from './useLibrary';
import type { Folder } from './folders';
import type { LibraryFile } from '../libraryFiles';
import {
    copyTitle,
    errorText,
    fileNames,
    formatSize,
    keyOf,
    nameOf,
    parentOf,
    readFiles,
    readFolders,
    saveDirectory,
    updateMetadata,
    type DiskRow,
} from './data';

export type Receipt = { target: Folder[]; success: number; skipped: string[]; failed: string[] };

// 对搜索结果按真实父目录显示原位置。不可读时保持明确的提示。
export function Inventory({ items, batch = false }: { items: DiskRow[]; batch?: boolean }) {
    const locationOf = useParentPaths(items);
    if (batch || items.length > 1) return <BatchInventory items={items} locationOf={locationOf} />;
    return (
        <div className="zl-objects">
            {items.map((item) => {
                return (
                    <div key={keyOf(item)}>
                        <div className="zl-object">
                            <FileGlyph item={item} />
                            <div>
                                <strong>{nameOf(item)}</strong>
                                <small>
                                    {'name' in item
                                        ? (item.child_folder_count ?? '—') +
                                          ' 个子文件夹 · ' +
                                          (item.subtree_file_count ?? item.file_count ?? '—') +
                                          ' 份文件'
                                        : formatSize(item.size_bytes)}
                                </small>
                            </div>
                        </div>
                        <div className="zl-origin">原位置　{locationOf(item)}</div>
                    </div>
                );
            })}
        </div>
    );
}

type Destination = { target: Folder[]; files: LibraryFile[]; folders: Folder[] };
function plan(items: DiskRow[], to: Destination, changes: Record<string, string>) {
    const taken = fileNames(to.files);
    for (const folder of to.folders) taken.add(folder.name.toLowerCase());
    const parent = to.target.at(-1);
    return items.map((item) => {
        const key = keyOf(item),
            isFolder = 'name' in item;
        const title = (changes[key] ?? nameOf(item)).trim();

        const lower = title.toLowerCase();
        const same = parentOf(item) === (parent?.folder_id ?? null);
        const denied = isFolder && !!parent && item.kind !== parent.kind;
        const bad = !title || (isFolder && title.includes('/')) || title.length > (isFolder ? 128 : 255);
        const collision =
            taken.has(lower) || (!isFolder && !(key in changes) && taken.has(item.filename.toLowerCase()));
        const skip = same || denied || bad || collision;
        const suggestion = collision && !same && !denied && !bad ? copyTitle(title, new Set([...taken, lower])) : '';
        if (!skip) {
            taken.add(lower);
            if (!isFolder) taken.add(item.filename.toLowerCase());
        }
        const reason = same
            ? '已在目标目录，无需移动。'
            : denied
              ? '跨分类移动接口待接入，请选择其他目录。'
              : bad
                ? '请填写有效名称。'
                : collision
                  ? isFolder
                      ? '有同名文件夹，请重命名或更换位置。'
                      : '有同名文件，请修改标题或保留两份。'
                  : '';
        return {
            item,
            key,
            title,
            reason,
            suggestion,
            skip,
        };
    });
}

// 统一展示目标和可执行范围，部分完成后保留失败或跳过项。
export function MoveDialog({
    items,
    close,
    done,
}: {
    items: DiskRow[];
    close: () => void;
    done: (result: Receipt, rest: string[]) => void;
}) {
    const [target, choose] = useState<Folder[]>();
    const [result, set] = useState<Destination>();
    const [names, rename] = useState<Record<string, string>>({});
    const [error, show] = useState('');
    const [busy, lock] = useState(false);
    usePageLeave(false, busy);
    const parent = target?.at(-1)?.folder_id ?? null;
    useEffect(() => {
        if (!target) return;
        const controller = new AbortController();
        Promise.all([readFiles(parent, controller.signal), readFolders(parent, controller.signal)])
            .then(([files, folders]) => {
                if (!controller.signal.aborted) set({ files, folders, target });
            })
            .catch((e) => {
                if (!controller.signal.aborted) show(errorText(e));
            });
        return () => controller.abort();
    }, [parent, target]);
    const entries = result && target === result.target ? plan(items, result, names) : [];
    const count = entries.filter((x) => !x.skip).length;
    const partial = count > 0 && count < entries.length;
    async function move() {
        if (!target || busy || !count) return;
        lock(true);
        const receipt: Receipt = { target, success: 0, failed: [], skipped: [] };
        const rest: string[] = [];
        for (const { item, key, skip, reason, title } of entries) {
            if (skip) {
                receipt.skipped.push(nameOf(item) + ' · ' + reason);
                rest.push(key);
                continue;
            }
            try {
                if ('name' in item) await saveDirectory(target, title, item);
                else await updateMetadata(item, parent, title);
                receipt.success++;
            } catch (e) {
                receipt.failed.push(nameOf(item) + ' · ' + errorText(e));
                rest.push(key);
            }
        }
        done(receipt, rest);
    }
    return (
        <AdminModal
            mask={{ closable: false }}
            open
            className="zl-dialog zl-move-dialog"
            title="移动到"
            width={620}
            okText={partial ? '移动其余 ' + count + ' 项' : '确认移动'}
            cancelText="取消"
            onCancel={() => {
                if (!busy) close();
            }}
            onOk={move}
            confirmLoading={busy}
            cancelButtonProps={{ disabled: busy }}
            okButtonProps={{ disabled: !count, className: 'admin-primary-gradient' }}
        >
            <div className="zl-fields">
                <Inventory items={items} />
                <DirectoryTree
                    required
                    label="目标位置"
                    value={target}
                    disabled={busy}
                    onChange={(path) => {
                        choose(path);
                        rename({});
                        show('');
                    }}
                    exclude={items.flatMap((x) => ('name' in x ? [x.folder_id] : []))}
                />
                <small className="zl-muted">
                    移动后保留文件内容、版本和课程关联。所选文件夹及其子目录不可作为目标。
                </small>
                {error && <div role="alert">{error}</div>}
                {entries.some((x) => x.reason || x.key in names) && (
                    <section className="zl-protection">
                        <b>
                            {count
                                ? '可移动 ' + count + ' 项，跳过 ' + (entries.length - count) + ' 项'
                                : '暂无可移动的项目'}
                        </b>
                        {entries
                            .filter((x) => x.reason || x.key in names)
                            .map((x) => (
                                <div key={x.key}>
                                    <strong>{nameOf(x.item)}</strong>
                                    <span id={'why-' + x.key}>{x.reason || '新名称可用'}</span>
                                    {(x.suggestion || x.key in names) && (
                                        <label>
                                            {'name' in x.item ? '新文件夹名称' : '新资料标题'}
                                            <Input
                                                required
                                                aria-describedby={'why-' + x.key}
                                                aria-invalid={!!x.reason}
                                                disabled={busy}
                                                value={names[x.key] ?? nameOf(x.item)}
                                                onChange={(e) => rename({ ...names, [x.key]: e.target.value })}
                                            />
                                            {x.suggestion && (
                                                <Button
                                                    disabled={busy}
                                                    onClick={() => rename({ ...names, [x.key]: x.suggestion })}
                                                >
                                                    {'name' in x.item ? '使用建议名称' : '保留两份'}
                                                </Button>
                                            )}
                                        </label>
                                    )}
                                </div>
                            ))}
                    </section>
                )}
            </div>
        </AdminModal>
    );
}
