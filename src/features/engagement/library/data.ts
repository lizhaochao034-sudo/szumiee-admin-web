// 资料列表按服务端可见范围读取，在同一页合并直接子目录与文件。
import { readData, type Page } from '../transport';
import type { LibraryFile } from '../libraryFiles';
import type { Folder } from './folders';

export type DiskRow = Folder | LibraryFile;
export type Order = { field: 'updated_at' | 'size_bytes'; direction: 1 | -1 };
export type Place = string | null;

// 隔离两类资源的主键，避免勾选时发生碰撞。
export function keyOf(item: DiskRow) {
    return 'file_id' in item ? 'f' + item.file_id : 'd' + item.folder_id;
}

export function nameOf(item: DiskRow) {
    return 'file_id' in item ? item.title : item.name;
}

export function parentOf(item: DiskRow) {
    return 'file_id' in item ? item.folder_id : item.parent_id;
}

export function formatSize(bytes: number) {
    if (bytes < 1024) return bytes + ' B';
    return bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : (bytes / 1024).toFixed(1) + ' KB';
}

export function folderSummary(dir: Folder) {
    const dirs = dir.child_folder_count,
        files = dir.file_count;
    if (dirs == null || files == null) return '—';
    return [dirs ? dirs + ' 个文件夹' : '', files ? files + ' 份文件' : ''].filter(Boolean).join(' · ') || '空文件夹';
}

async function collect<T>(resource: string, params: URLSearchParams, signal?: AbortSignal) {
    const rows: T[] = [];
    let offset = 0;
    for (;;) {
        params.set('offset', String(offset));
        params.set('limit', '100');
        const page = await readData<Page<T>>(resource + '?' + params, 'GET', undefined, signal);
        if (!Array.isArray(page.items)) throw new Error('资料列表响应不完整');
        rows.push(...page.items);
        if (page.next_offset == null) return rows;
        if (!Number.isSafeInteger(page.next_offset) || page.next_offset <= offset) throw new Error('分页读取异常');
        offset = page.next_offset;
    }
}

// 仅获取本层目录，树展开时按需调用。
export function readFolders(id: Place, signal?: AbortSignal) {
    return collect<Folder>('library/folders', new URLSearchParams(id ? { parent_id: id } : {}), signal);
}

// 仅为批量清单合计可见的子目录与文件。不可读的层级不能当作空目录。
export async function inventoryCount(root: Folder, signal: AbortSignal) {
    const pending = [root];
    const seen = new Set<string>();
    let files = 0;
    for (const folder of pending) {
        signal.throwIfAborted();
        if (seen.has(folder.folder_id)) throw new Error('目录层级异常');
        seen.add(folder.folder_id);
        if (root.subtree_file_count == null) {
            if (folder.file_count == null) throw new Error('文件数量不可用');
            files += folder.file_count;
        }
        if (folder.child_folder_count === 0) continue;
        const children = await readFolders(folder.folder_id, signal);
        if (folder.child_folder_count != null && children.length !== folder.child_folder_count) {
            throw new Error('目录数量已变化');
        }
        for (const child of children) pending.push(child);
    }
    return { folders: seen.size, files: root.subtree_file_count ?? files };
}

// undefined 对应跨目录搜索，null 仅查询根目录文件。
export function readFiles(id: Place | undefined, signal?: AbortSignal) {
    const params = new URLSearchParams({ include_references: 'true' });
    if (id === null) params.set('root_only', 'true');
    else if (id) params.set('folder_id', id);
    return collect<LibraryFile>('library/files', params, signal);
}

// 目录始终在前，文件按当前列排序，默认沿用服务端顺序。
export function arrangeRows(folders: Folder[], files: LibraryFile[], order?: Order): DiskRow[] {
    const sorted = files.slice();
    if (order)
        sorted.sort(
            (a, b) =>
                order.direction *
                (order.field === 'size_bytes'
                    ? a.size_bytes - b.size_bytes
                    : Date.parse(a.updated_at || '') - Date.parse(b.updated_at || '')),
        );
    return [...folders, ...sorted];
}

export function errorText(e: unknown) {
    return e instanceof Error ? e.message : '操作失败，请重试。';
}

export function fullPath(path: Folder[]) {
    return ['全部资料', ...path.map((x) => x.name)].join(' / ');
}

// 将名称校验与权限、目录及网络错误分开，供表单原位提示。
export class FolderNameError extends Error {}

// 与后端同步校验同级名称，移动不改写原类型。
export async function saveDirectory(path: Folder[], name: string, folder?: Folder) {
    const parent = path.at(-1),
        parent_id = parent?.folder_id ?? null;
    if (!name) throw new FolderNameError('请输入文件夹名称');
    if (name.includes('/')) throw new FolderNameError('文件夹名称不能包含 /');
    if (folder && parent && parent.kind !== folder.kind) throw new Error('跨分类移动接口待接入，请选择其他位置。');
    if (folder && path.some((x) => x.folder_id === folder.folder_id)) throw new Error('不能移动到自身或下级文件夹。');
    const siblings = await readFolders(parent_id);
    if (siblings.some((x) => x.folder_id !== folder?.folder_id && x.name.toLowerCase() === name.toLowerCase())) {
        throw new FolderNameError('该位置已存在同名文件夹。');
    }
    const updated = folder
        ? await readData<Folder>('library/folders/' + folder.folder_id, 'PATCH', {
              name,
              parent_id,
              expected_version: folder.version,
          })
        : await readData<Folder>('library/folders', 'POST', { name, parent_id, kind: parent?.kind ?? 'custom' });
    if (
        !updated?.folder_id ||
        updated.name !== name ||
        updated.parent_id !== parent_id ||
        (folder && (updated.folder_id !== folder.folder_id || updated.version <= folder.version))
    )
        throw new Error('目录保存结果待核实，请刷新。');
    return updated;
}

// 保存资料的可编辑字段，其他历史字段留给服务端保留。
export async function updateMetadata(
    item: LibraryFile,
    folder_id: Place,
    title: string,
    description = item.description,
) {
    const body: Record<string, unknown> = { expected_version: item.version };
    if (item.folder_id !== folder_id) body.folder_id = folder_id;
    if (item.title !== title) body.title = title;
    if (item.description !== description) body.description = description;
    const result = await readData<LibraryFile>('library/files/' + item.file_id, 'PATCH', body);
    if (
        result?.file_id !== item.file_id ||
        result.version <= item.version ||
        result.folder_id !== folder_id ||
        result.title !== title ||
        result.content_version !== item.content_version ||
        result.description !== description
    ) {
        throw new Error('保存结果待核实，请刷新后重试。');
    }
    return result;
}

// 保留两份时在扩展名前追加递增编号。
export function copyTitle(title: string, names: Set<string>) {
    const dot = title.lastIndexOf('.');
    const base = dot > 0 ? title.slice(0, dot) : title,
        ext = dot > 0 ? title.slice(dot) : '';
    for (let n = 1; ; n++) {
        const candidate = base + ' (' + n + ')' + ext;
        if (!names.has(candidate.toLowerCase())) return candidate;
    }
}

// 详情与删除保护按各自的展示口径标注引用来源。
export function referenceName(kind: string, location: 'detail' | 'delete') {
    switch (kind) {
        case 'badge':
            return '徽章颁发';
        case 'certification':
            return '工程师认定';
        case 'notification':
            return '消息通知';
        case 'avatar':
            return location === 'detail' ? '成员头像' : '人员管理';
        case 'course':
            return location === 'detail' ? '课程' : '课程库';
        default:
            return location === 'detail' ? '其他资料' : '其他业务';
    }
}

export function fileNames(files: LibraryFile[]) {
    return new Set(files.flatMap((f) => [f.title.trim().toLowerCase(), f.filename.trim().toLowerCase()]));
}
