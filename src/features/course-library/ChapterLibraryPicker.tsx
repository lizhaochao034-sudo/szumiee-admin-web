// 读取有权访问的通用资料。关联时保留 API 返回的文件 ID 与当前内容标识。
import { Alert, Button, Checkbox, Empty, Spin } from 'antd';
import { useState } from 'react';
import { AdminSearchInput } from '../../shared/AdminSearchInput';
import { AdminColumnFilter } from '../../shared/AdminColumnFilter';
import { AdminResourceEditor } from '../../shared/AdminResourceEditor';
import { Pagination } from '../../shared/Pagination';
import { useListing } from '../engagement/transport';
import type { LibraryFile } from '../engagement/libraryFiles';
import type { SelectedSource } from './courseDraftMaterialsData';
import type { ChapterLibraryMaterial } from '../learning-data/types';

function kind(file: LibraryFile) {
    return file.filename.includes('.') ? file.filename.split('.').at(-1)?.toUpperCase() || '其他' : '其他';
}
function bytes(n?: number) {
    if (n === undefined) return '—';
    if (n < 1024) return n + ' B';
    return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.ceil(n / 1024) + ' KB';
}
const chooseKey = (item: LibraryFile) => item.file_id;
type Props = {
    materials: { library_file_id?: string | null }[];
    remaining: number;
    onConfirm: (files: (ChapterLibraryMaterial & SelectedSource)[]) => void;
    onClose: () => void;
};

// 从资料库选择可用资料，应用前核对文件引用。
export default function ChapterLibraryPicker({ materials, remaining, onConfirm, onClose }: Props) {
    const [attempt, setAttempt] = useState(0);
    const [query, setQuery] = useState('');
    const [types, setTypes] = useState<string[]>([]);
    const [page, setPage] = useState(1);
    const [warning, setWarning] = useState('');
    const [ids, pick] = useState<string[]>([]);
    const listing = useListing<LibraryFile>('library/files?purpose=general&limit=100&offset=0', attempt, true);
    const all = listing?.page?.items ?? [];
    const term = query.trim().toLowerCase();
    const results = all.filter(
        (row) =>
            (!types.length || types.includes(kind(row))) &&
            (row.title + ' ' + row.filename).toLowerCase().includes(term),
    );
    const pages = Math.max(1, Math.ceil(results.length / 20));
    const rows = results.slice((page - 1) * 20, page * 20);
    const linked = (file: LibraryFile) => materials.some((m) => m.library_file_id === file.file_id);
    const unavailable = (file: LibraryFile) =>
        linked(file) || !file.file_id || !Number.isSafeInteger(file.content_version) || file.content_version < 1;
    const available = rows.filter((row) => !unavailable(row)).map(chooseKey);
    const count = available.filter((id) => ids.includes(id)).length;
    const chosen = all.filter((row) => ids.includes(row.file_id) && !unavailable(row));
    function reset() {
        setPage(1);
        pick([]);
        setWarning('');
    }
    function apply(value: string[]) {
        setTypes(value);
        reset();
    }
    function select(keys: string[], yes: boolean) {
        const next = yes ? [...new Set([...ids, ...keys])] : ids.filter((id) => !keys.includes(id));
        if (next.length > remaining) {
            setWarning('最多还可添加 ' + remaining + ' 项，请逐项选择');
            return;
        }
        setWarning('');
        pick(next);
    }
    return (
        <AdminResourceEditor
            upload={null}
            links={null}
            busy={false}
            dirty={!!ids.length}
            close={onClose}
            okText="关联所选资料"
            canApply={chosen.length > 0 && chosen.length === ids.length && chosen.length <= remaining}
            footerNote={'已选 ' + chosen.length + ' 项 · 可选 ' + remaining + ' 项'}
            apply={() =>
                onConfirm(
                    chosen.map((row) => ({
                        name: row.filename,
                        source: { filename: row.filename, size_bytes: row.size_bytes },
                        library_file_id: row.file_id,
                        library_content_version: row.content_version,
                    })),
                )
            }
            picker={
                <>
                    <div className="ce-row ce-library-search admin-controls">
                        <AdminSearchInput
                            aria-label="搜索资料名称"
                            placeholder="搜索资料名称"
                            value={query}
                            onQuery={(q) => {
                                setQuery(q);
                                reset();
                            }}
                        />
                        <div className="ce-tools">
                            <span>
                                筛选结果 <b>{listing?.page ? results.length : '—'}</b> 项
                            </span>
                            <Button
                                onClick={() => {
                                    setQuery('');
                                    apply([]);
                                }}
                            >
                                清空筛选
                            </Button>
                        </div>
                    </div>
                    {!!types.length && (
                        <div className="cl-chips">
                            {types.map((t) => (
                                <button key={t} onClick={() => apply(types.filter((v) => v !== t))}>
                                    文件类型 · {t} ×
                                </button>
                            ))}
                        </div>
                    )}
                    {warning && <Alert title={warning} type="warning" />}
                    {!listing ? (
                        <Spin />
                    ) : listing.error ? (
                        <Alert
                            type="error"
                            title={listing.error}
                            action={<Button onClick={() => setAttempt((n) => n + 1)}>重试</Button>}
                        />
                    ) : (
                        <>
                            <div className="ce-review-grid ce-picker">
                                <table aria-label="资料库文件">
                                    <thead>
                                        <tr>
                                            <th>
                                                <Checkbox
                                                    aria-label="全选本页资料"
                                                    disabled={!available.length}
                                                    checked={!!count && count === available.length}
                                                    indeterminate={!!count && count < available.length}
                                                    onChange={(event) => select(available, event.target.checked)}
                                                />
                                            </th>
                                            <th>资料名称</th>
                                            <th>
                                                <AdminColumnFilter
                                                    label="文件类型"
                                                    options={Object.fromEntries(
                                                        all.map((file) => [kind(file), kind(file)]),
                                                    )}
                                                    selected={types}
                                                    apply={apply}
                                                />
                                            </th>
                                            <th>大小</th>
                                            <th>更新时间</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {rows.map((file) => {
                                            const checked = ids.includes(file.file_id);
                                            return (
                                                <tr key={file.file_id} data-selected={checked}>
                                                    <td>
                                                        <Checkbox
                                                            checked={checked}
                                                            aria-label={file.title || file.filename}
                                                            disabled={
                                                                unavailable(file) ||
                                                                (!checked && ids.length >= remaining)
                                                            }
                                                            onChange={(e) => select([file.file_id], e.target.checked)}
                                                        />
                                                    </td>
                                                    <td>
                                                        {file.title || file.filename}
                                                        {linked(file) && <small>已关联</small>}
                                                    </td>
                                                    <td>{kind(file)}</td>
                                                    <td>{bytes(file.size_bytes)}</td>
                                                    <td>
                                                        {file.updated_at
                                                            ? new Date(file.updated_at).toLocaleDateString('sv-SE')
                                                            : '—'}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                                {!rows.length && (
                                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="无匹配资料" />
                                )}
                            </div>
                            <div className="cl-paging">
                                共 {results.length} 条
                                <Pagination label="资料分页" page={page} totalPages={pages} onChange={setPage} />
                            </div>
                        </>
                    )}
                </>
            }
        />
    );
}
