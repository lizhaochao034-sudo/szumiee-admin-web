// 资料管理范围、读取和当前页选择。目录或重新加载发生变化时取消旧请求。
import { useEffect, useMemo, useState, useLayoutEffect, useRef } from 'react';
import { App } from 'antd';
import { useAdminSession } from '../../auth/session';
import type { LibraryFile } from '../libraryFiles';
import { PAGE_SIZE, readFolderPath, type Folder } from './folders';
import {
    fullPath,
    parentOf,
    arrangeRows,
    keyOf,
    readFiles,
    readFolders,
    type DiskRow,
    type Order,
    errorText,
} from './data';

// 主列表中的选择只对本页生效。
export function useLibrary(clearReceipt: () => void) {
    const caps = useAdminSession().identity.write_capabilities;
    const foldersAllowed = caps?.business_admin === true && caps.library_folder_write === true;
    const filesAllowed = caps?.library_file_write === true;
    const [path, setPath] = useState<Folder[]>([]);
    const id = path.at(-1)?.folder_id ?? null;
    const [query, setQuery] = useState('');
    const [order, setOrder] = useState<Order>();
    const [page, setPage] = useState(1);

    const { message } = App.useApp();

    const [selection, select] = useState<string[]>([]);
    const searchMode = !!query.trim();
    // 只有手动刷新同一范围时保留上次结果，切换目录、搜索或写入后不展示旧记录。
    const scope = useMemo(() => ({ id, searchMode }), [id, searchMode]);
    const [revision, reload] = useState<{ manualScope?: typeof scope }>({});
    const request = useMemo(() => ({ scope, manual: revision.manualScope === scope }), [scope, revision]);
    const [result, setData] = useState<{
        request: typeof request;
        folders: Folder[];
        files: LibraryFile[];
        failed?: boolean;
    }>();
    const loading = result?.request !== request;
    const data = !loading || (request.manual && result?.request.scope === scope) ? result : undefined;
    const [highlight, mark] = useState('');
    const [scrollTarget, focusRow] = useState('');
    const [notice, notify] = useState('');
    const positions = useRef(new Map<string | null, { page: number; top: number }>());
    const scrollTo = useRef<number | undefined>(undefined);
    const pending = useRef<AbortController | undefined>(undefined);

    useEffect(() => {
        const controller = new AbortController();
        const signal = controller.signal;
        const { id, searchMode } = request.scope;
        Promise.all([
            searchMode ? Promise.resolve([]) : readFolders(id, signal),
            readFiles(searchMode ? undefined : id, signal),
        ])
            .then(([folders, files]) => {
                if (signal.aborted) return;
                setData({ request, folders, files });
                if (request.manual) {
                    mark('');
                    focusRow('');
                    void message.success({ key: 'library-refresh', content: '列表已刷新' });
                }
            })
            .catch(() => {
                if (signal.aborted) return;
                select([]);
                setData((previous) => {
                    // 失败后只保留同一范围的统计，不展示可操作的旧行。
                    if (request.manual && previous?.request.scope === request.scope) {
                        return { ...previous, request, failed: true };
                    }
                    return { request, folders: [], files: [], failed: true };
                });
            });
        return () => controller.abort();
    }, [request, message]);
    useEffect(() => () => pending.current?.abort(), []);
    const rows = useMemo(() => {
        const text = query.trim().toLocaleLowerCase();
        const files = data?.files ?? [];
        return arrangeRows(
            data?.folders ?? [],
            text
                ? files.filter((x) =>
                      [x.title, x.filename, x.description, x.category].some((field) =>
                          field?.toLocaleLowerCase().includes(text),
                      ),
                  )
                : files,
            order,
        );
    }, [data, order, query]);
    const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    const destination = highlight || scrollTarget;
    const index = destination ? rows.findIndex((item) => keyOf(item) === destination) : -1;
    const current = index < 0 ? Math.min(page, totalPages) : Math.floor(index / PAGE_SIZE) + 1;
    useLayoutEffect(() => {
        if (!data) return;
        if (destination && index >= 0) {
            document
                .querySelector<HTMLElement>('[data-resource="' + CSS.escape(destination) + '"]')
                ?.scrollIntoView({ block: 'nearest' });
        } else if (scrollTo.current !== undefined)
            document.querySelector('[data-admin-scroll]')?.scrollTo(0, scrollTo.current);
        scrollTo.current = undefined;
    }, [data, destination, highlight, index, current]);
    const visible = useMemo(
        () => (data?.failed ? [] : rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)),
        [current, rows, data?.failed],
    );
    const selected = visible.filter((item) => selection.includes(keyOf(item)));
    function toggle(item: DiskRow) {
        const key = keyOf(item);
        select((old) => (old.includes(key) ? old.filter((x) => x !== key) : [...old, key]));
    }
    function flip(next: number) {
        pending.current?.abort();
        clearReceipt();
        setPage(next);
        select([]);
        mark('');
        focusRow('');
        notify('');
        scrollTo.current = 0;
    }
    function remember() {
        if (!searchMode)
            positions.current.set(id, {
                page: current,
                top: document.querySelector('[data-admin-scroll]')?.scrollTop ?? 0,
            });
    }
    function restore(next: string | null) {
        const saved = positions.current.get(next);
        flip(saved?.page ?? 1);
        scrollTo.current = saved?.top ?? 0;
    }
    function sort(field: Order['field']) {
        setOrder(
            order?.field !== field
                ? { field, direction: 1 }
                : order.direction === 1
                  ? { field, direction: -1 }
                  : undefined,
        );
        flip(1);
    }
    function go(next: Folder[]) {
        remember();
        setPath(next);
        setQuery('');
        restore(next.at(-1)?.folder_id ?? null);
    }
    function search(value: string) {
        if (!searchMode && value.trim()) remember();
        setQuery(value);
        if (!value.trim() && searchMode) restore(id);
        else flip(1);
    }
    async function locate(file: LibraryFile) {
        pending.current?.abort();
        const ctrl = new AbortController();
        pending.current = ctrl;
        try {
            const next = await readFolderPath(file.folder_id, ctrl.signal);
            if (ctrl.signal.aborted) return;
            go(next);
            mark(keyOf(file));
        } catch (e) {
            if (!ctrl.signal.aborted) notify(errorText(e));
        }
    }
    function refresh() {
        reload({});
    }
    function saved(target: Folder[], item: DiskRow) {
        go(target);
        refresh();
        if ('name' in item) focusRow(keyOf(item));
        else mark(keyOf(item));
    }
    return {
        saved,
        searchMode,
        notice,
        notify,
        highlight,
        locate,
        foldersAllowed,
        filesAllowed,
        path,
        id,
        query,
        order,
        selection,
        select,
        selected,
        toggle,
        flip,
        sort,
        go,
        search,
        refresh,
        refreshList() {
            if (loading) return;
            // 清除定位色后保留定位实际到达的页码。
            setPage(current);
            reload({ manualScope: scope });
        },
        rows,
        visible,
        totalPages,
        current,
        loading,
        refreshing: loading && request.manual,
        failed: data?.failed,
        folderCount: data?.folders.length ?? 0,
    };
}

// 同一页或清单内按父目录去重。仅在需要原位置时读取路径，切换列表时取消未完成的查询。
export function useParentPaths(items?: DiskRow[]) {
    const [paths, set] = useState<Record<string, string>>({});
    useEffect(() => {
        if (!items) return;
        const controller = new AbortController();
        const ids = new Set(items.map(parentOf));
        for (const id of ids)
            if (id)
                void readFolderPath(id, controller.signal)
                    .then((path) => {
                        if (!controller.signal.aborted) set((old) => ({ ...old, [id]: fullPath(path) }));
                    })
                    .catch(() => {
                        if (!controller.signal.aborted) set((old) => ({ ...old, [id]: '路径读取失败' }));
                    });
        return () => controller.abort();
    }, [items]);
    return (item: DiskRow) => {
        const id = parentOf(item);
        return id ? (paths[id] ?? '加载中…') : '全部资料';
    };
}

export type Library = ReturnType<typeof useLibrary>;
