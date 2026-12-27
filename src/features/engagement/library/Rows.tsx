// 列表只读取当前页的关联课程，详情不可读时不把缺失信息当成未关联。
import { useEffect, useState } from 'react';
import {
    CaretDownFilled,
    CaretUpFilled,
    FileImageFilled,
    FileExcelFilled,
    FilePdfFilled,
    FileTextFilled,
    FolderFilled,
    FileWordFilled,
    FilePptFilled,
    FileZipFilled,
    VideoCameraFilled,
} from '@ant-design/icons';
import { refreshLibraryFile, type LibraryFile } from '../libraryFiles';
import { formatSize, inventoryCount, nameOf, keyOf, type DiskRow } from './data';

type Counts = { folders: number; files: number };

// 现有资料按选中项汇总。回收站只用记录附带的快照，避免读取已删除的路径。
export function BatchInventory({
    items,
    locationOf,
    removed = false,
    all = false,
}: {
    items: DiskRow[];
    locationOf: (item: DiskRow, index: number) => string;
    removed?: boolean;
    all?: boolean;
}) {
    const [counts, setCounts] = useState<Record<string, Counts | null>>({});
    useEffect(() => {
        if (removed) return;
        const controller = new AbortController();
        const { signal } = controller;
        async function collect() {
            const result: Record<string, Counts | null> = {};
            for (const item of items) {
                if (signal.aborted) return;
                if ('name' in item) {
                    result[item.folder_id] = await inventoryCount(item, signal).catch(() => null);
                }
            }
            if (!signal.aborted) setCounts(result);
        }
        void collect();
        return () => controller.abort();
    }, [items, removed]);

    const entries = items.map((item) => {
        if (!('name' in item)) return { folders: 0, files: 1 };
        if (!removed) return counts[item.folder_id];
        const files = item.subtree_file_count ?? item.file_count;
        return item.child_folder_count === 0 && files != null ? { folders: 1, files } : null;
    });
    const total = entries.reduce<Counts>(
        (sum, entry) => ({
            folders: sum.folders + (entry?.folders ?? 0),
            files: sum.files + (entry?.files ?? 0),
        }),
        { folders: 0, files: 0 },
    );
    const summary = entries.some((entry) => entry === null)
        ? '—'
        : entries.some((entry) => entry === undefined)
          ? '统计中…'
          : [total.folders && total.folders + ' 个文件夹', total.files && total.files + ' 份文件']
                .filter(Boolean)
                .join('、');

    return (
        <section className="zl-inventory">
            <strong>
                {all ? '全部' : '已选'} {items.length} 项
            </strong>
            <small>含子目录在内，共 {summary}</small>
            <ul tabIndex={0} aria-label="操作对象及原路径">
                {items.map((item, index) => {
                    const count = entries[index];
                    const info =
                        count &&
                        [count.folders > 1 && count.folders - 1 + ' 个子文件夹', count.files && count.files + ' 份文件']
                            .filter(Boolean)
                            .join(' · ');
                    return (
                        <li key={keyOf(item)}>
                            <FileGlyph item={item} />
                            <div>
                                <b>{nameOf(item)}</b>
                                <span>{locationOf(item, index)}</span>
                            </div>
                            <small>
                                {'file_id' in item ? formatSize(item.size_bytes) : count ? info || '空文件夹' : '—'}
                            </small>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}

// 排序图标独立放在标题右侧。两个列表各自控制排序的方向和循环顺序。
export function SortHeader({ label, direction, onSort }: { label: string; direction: number; onSort: () => void }) {
    return (
        <th aria-sort={direction === 1 ? 'ascending' : direction === -1 ? 'descending' : 'none'}>
            <button type="button" className="zl-sort" onClick={onSort}>
                {label}
                <span aria-hidden="true">
                    <CaretUpFilled className={direction === 1 ? 'on' : ''} />
                    <CaretDownFilled className={direction === -1 ? 'on' : ''} />
                </span>
            </button>
        </th>
    );
}

// 按扩展名显示原型中的资料类型图标。
export function FileGlyph({ item }: { item: DiskRow | Pick<LibraryFile, 'filename'> }) {
    if (!('filename' in item)) return <FolderFilled style={{ color: '#eeb446' }} />;
    const name = item.filename;
    if (/\.(png|jpe?g|webp|gif|svg)$/i.test(name)) return <FileImageFilled style={{ color: '#9170c2' }} />;
    if (/\.(csv|xlsx?)$/i.test(name)) return <FileExcelFilled style={{ color: '#349b70' }} />;
    if (/\.pdf$/i.test(name)) return <FilePdfFilled style={{ color: '#da5656' }} />;
    if (/\.docx?$/i.test(name)) return <FileWordFilled style={{ color: '#528bd6' }} />;
    if (/\.pptx?$/i.test(name)) return <FilePptFilled style={{ color: '#ec8154' }} />;
    if (/\.(zip|rar|7z)$/i.test(name)) return <FileZipFilled style={{ color: '#bb864b' }} />;
    if (/\.(mp4|mov|avi)$/i.test(name)) return <VideoCameraFilled style={{ color: '#6872cc' }} />;
    return <FileTextFilled style={{ color: '#8995ab' }} />;
}

function Labels({ names }: { names?: string[] }) {
    const [expanded, toggle] = useState(false);
    if (!names)
        return (
            <span className="zl-muted" title="关联信息待接入">
                待接入
            </span>
        );
    if (!names.length) return <span className="zl-muted">未关联</span>;
    return (
        <div className="zl-labels">
            {names.slice(0, expanded ? names.length : 1).map((name) => (
                <span key={name}>{name}</span>
            ))}
            {names.length > 1 && (
                <button
                    type="button"
                    aria-expanded={expanded}
                    aria-label={(expanded ? '收起' : '展开') + names[0] + '等关联'}
                    onClick={() => toggle(!expanded)}
                >
                    {expanded ? '收起' : '另 ' + (names.length - 1) + ' 项'}
                </button>
            )}
        </div>
    );
}

// 按可见来源显示关联信息，不能用历史归档资料推断当前学习路线。
export function Relations({ file }: { file: LibraryFile }) {
    const [value, setDetail] = useState<{ file: LibraryFile; data: LibraryFile }>();
    const detail = value?.file === file ? value.data : undefined;
    useEffect(() => {
        if (file.reference_count === undefined) return;
        const ctrl = new AbortController();

        void refreshLibraryFile(file, ctrl.signal)
            .then((x) => {
                if (!ctrl.signal.aborted) setDetail({ file, data: x });
            })
            .catch(() => {});
        return () => ctrl.abort();
    }, [file]);
    const courses = detail?.course_usages;
    const hasCourseReference = detail?.references.some((ref) => ref.kind === 'course');
    const names =
        courses && (!hasCourseReference || courses.length)
            ? Array.from(new Set(courses.map((x) => x.course_name)))
            : undefined;
    const empty = courses?.length === 0 && !detail?.references.length && file.reference_count === 0;
    return (
        <>
            <td>
                <Labels names={empty ? [] : undefined} />
            </td>
            <td>
                <Labels names={names} />
            </td>
        </>
    );
}
