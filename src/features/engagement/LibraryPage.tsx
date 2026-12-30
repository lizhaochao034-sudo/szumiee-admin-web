// 资料管理 V7。页面只维护文件和目录，课程引用由对应业务模块管理。
import { useRef, useState, useEffect } from 'react';
import { App, Button, Checkbox, Dropdown, Empty, Space } from 'antd';
import {
    DeleteOutlined,
    EllipsisOutlined,
    FolderOpenFilled,
    ArrowLeftOutlined,
    PlusOutlined,
    ReloadOutlined,
    RightOutlined,
    UploadOutlined,
} from '@ant-design/icons';
import { useSearchParams } from 'react-router';
import { AdminSearchInput } from '../../shared/AdminSearchInput';
import { Pagination } from '../../shared/Pagination';
import { useLibrary, useParentPaths, type Library } from './library/useLibrary';
import { FileGlyph, Relations, SortHeader } from './library/Rows';
import { formatSize, folderSummary, keyOf, nameOf, type DiskRow, type Order } from './library/data';
import { FolderDialog } from './library/FolderDialog';
import { UploadDialog } from './library/UploadDialog';
import { DocumentDialog } from './library/DocumentDialog';
import { MoveDialog, type Receipt } from './library/MoveDialog';
import { DeleteDialog, type PendingDeletion } from './library/DeleteDialog';
import { RecyclePage } from './library/RecyclePage';
import { type RecycleService, summarize } from './library/recycle';
import './library-page.css';

type Action = 'folder' | 'upload' | 'edit' | 'view' | 'move' | 'delete';
type Dialog = { action: Action; items: DiskRow[] };
type Open = (action: Action, items?: DiskRow[]) => void;

function Trail({ library: m }: { library: Library }) {
    const all = [{ name: '全部资料', folder_id: '' }, ...m.path];
    return (
        <nav className="zl-trail" aria-label="资料目录">
            {all.map((f, i) => {
                const last = i === all.length - 1;
                const hidden = all.length > 4 && i > 0 && i < all.length - 2;
                if (hidden && i !== 1) return null;
                return (
                    <span key={f.folder_id}>
                        {i > 0 && <RightOutlined aria-hidden="true" />}
                        {hidden ? (
                            <Dropdown
                                menu={{
                                    items: all.slice(1, -2).map((folder, index) => ({
                                        key: folder.folder_id,
                                        label: folder.name,
                                        onClick: () => m.go(m.path.slice(0, index + 1)),
                                    })),
                                }}
                            >
                                <button aria-label="展开路径" aria-haspopup="menu">
                                    <EllipsisOutlined />
                                </button>
                            </Dropdown>
                        ) : last ? (
                            <strong>{f.name}</strong>
                        ) : (
                            <button onClick={() => m.go(m.path.slice(0, i))}>{f.name}</button>
                        )}
                    </span>
                );
            })}
        </nav>
    );
}

function Sorter({ library: m, field, label }: { library: Library; field: Order['field']; label: string }) {
    const dir = m.order?.field === field ? m.order.direction : 0;
    return <SortHeader label={label} direction={dir} onSort={() => m.sort(field)} />;
}

function CreateActions({ library: m, open, compact }: { library: Library; open: Open; compact?: boolean }) {
    return (
        <>
            <Button
                icon={compact ? undefined : <PlusOutlined />}
                disabled={!m.foldersAllowed}
                onClick={() => open('folder')}
            >
                新建文件夹
            </Button>
            <Button
                type="primary"
                className="admin-primary-gradient"
                disabled={!m.filesAllowed}
                icon={<UploadOutlined />}
                onClick={() => open('upload')}
            >
                上传文件
            </Button>
        </>
    );
}

function Toolbar({ library: m, open, clear }: { library: Library; open: Open; clear: () => void }) {
    const count = m.selected.length;
    const dirs = m.selected.filter((x) => 'name' in x).length;
    const blocked = m.selected.some((x) => ('name' in x ? !m.foldersAllowed : !m.filesAllowed));
    return (
        <div className="zl-bar">
            <AdminSearchInput
                aria-label="搜索所有目录的文件"
                value={m.query}
                placeholder="搜索所有目录的文件"
                onQuery={m.search}
            />
            <div className="zl-slot">
                <div className="zl-actions" inert={count > 0} aria-hidden={count > 0}>
                    {m.id && !m.searchMode && (
                        <Button icon={<ArrowLeftOutlined />} onClick={() => m.go(m.path.slice(0, -1))}>
                            返回上一级
                        </Button>
                    )}
                    <Button
                        icon={<ReloadOutlined spin={m.refreshing} />}
                        disabled={m.loading}
                        aria-busy={m.refreshing}
                        onClick={m.refreshList}
                    >
                        刷新
                    </Button>
                    <CreateActions library={m} open={open} />
                </div>
                <div
                    className="zl-actions zl-batch"
                    role="group"
                    aria-label="批量操作"
                    inert={!count}
                    aria-hidden={!count}
                >
                    <strong
                        role="status"
                        aria-live="polite"
                        aria-atomic="true"
                        title={dirs + ' 个文件夹，' + (count - dirs) + ' 份文件'}
                    >
                        已选 {count} 项
                    </strong>
                    <Button onClick={clear}>清除勾选</Button>
                    <Button icon={<FolderOpenFilled />} disabled={blocked} onClick={() => open('move', m.selected)}>
                        移动到
                    </Button>
                    <Button
                        danger
                        icon={<DeleteOutlined />}
                        disabled={blocked}
                        onClick={() => open('delete', m.selected)}
                    >
                        删除
                    </Button>
                </div>
            </div>
        </div>
    );
}

// 行尾操作仅针对当前项目，选择框与打开、编辑互不联动。
function ItemRow({
    item,
    library: m,
    open,
    location,
}: {
    item: DiskRow;
    library: Library;
    open: Open;
    location?: string;
}) {
    const folder = 'name' in item;
    const selected = m.selection.includes(keyOf(item));
    const title = nameOf(item);
    const editable = folder ? m.foldersAllowed : m.filesAllowed;
    const secondary = folder ? folderSummary(item) : (location ?? (item.title === item.filename ? '' : item.filename));
    return (
        <tr
            className={selected ? 'zl-checked' : m.highlight === keyOf(item) ? 'zl-found' : ''}
            data-resource={keyOf(item)}
        >
            <td>
                <Checkbox aria-label={'选择 ' + title} checked={selected} onChange={() => m.toggle(item)} />
            </td>
            <td>
                <button
                    type="button"
                    className="zl-name"
                    onClick={() => (folder ? m.go([...m.path, item]) : open('view', [item]))}
                >
                    <FileGlyph item={item} />
                    <span>
                        <b title={title}>{title}</b>
                        {secondary && <small title={secondary}>{secondary}</small>}
                    </span>
                </button>
            </td>
            {folder ? (
                <>
                    <td>—</td>
                    <td>—</td>
                    <td>—</td>
                    <td>—</td>
                </>
            ) : (
                <>
                    <Relations file={item} />
                    <td>{item.updated_at?.slice(0, 10) ?? '—'}</td>
                    <td>{formatSize(item.size_bytes)}</td>
                </>
            )}
            <td>
                <div className="zl-links">
                    {!folder && m.searchMode && <button onClick={() => m.locate(item)}>定位</button>}
                    {folder ? (
                        <button disabled={!editable} onClick={() => open('edit', [item])}>
                            编辑
                        </button>
                    ) : (
                        <button onClick={() => open('view', [item])}>详情</button>
                    )}
                    <button className="zl-red" disabled={!editable} onClick={() => open('delete', [item])}>
                        删除
                    </button>
                </div>
            </td>
        </tr>
    );
}

// 沿用管理后台外框，当前目录的文件和文件夹共用一个分页器。
export function LibraryPage({ service }: { service?: RecycleService } = {}) {
    const [trashCount, setTrashCount] = useState<number>();
    const [deletionResult, feedback] = useState('');
    const [receipt, report] = useState<Receipt>();
    const m = useLibrary(() => report(undefined));
    const locationOf = useParentPaths(m.searchMode ? m.visible : undefined);
    const { message } = App.useApp();
    const scope = useRef<HTMLElement>(null);

    const [dialog, setDialog] = useState<Dialog>();
    const [deletion, confirmDelete] = useState<PendingDeletion>();
    const open: Open = (action, items = []) => {
        feedback('');
        if (action === 'delete') confirmDelete({ items, dirty: false, batch: items === m.selected });
        else setDialog({ action, items });
    };
    // 与顶栏使用同一个视图参数，往返不丢失当前目录、排序和查询。
    const [params, setParams] = useSearchParams();
    const inBin = params.get('view') === 'recycle';
    const binTrigger = useRef<HTMLButtonElement>(null);
    const wasInBin = useRef(inBin);
    useEffect(() => {
        if (wasInBin.current && !inBin) binTrigger.current?.focus();
        wasInBin.current = inBin;
    }, [inBin]);

    function switchBin(enter: boolean) {
        const next = new URLSearchParams(params);
        if (enter) {
            m.select([]);
            feedback('');
            report(undefined);
            next.set('view', 'recycle');
        } else {
            next.delete('view');
            m.refresh();
        }
        setParams(next, { replace: true });
    }

    useEffect(() => {
        if (!service || inBin) return;
        const ctrl = new AbortController();
        void service
            .count(ctrl.signal)
            .then((n) => {
                if (!ctrl.signal.aborted) setTrashCount(n);
            })
            .catch(() => {
                if (!ctrl.signal.aborted) setTrashCount(undefined);
            });
        return () => ctrl.abort();
    }, [service, inBin, deletionResult]);
    if (inBin) return <RecyclePage service={service} back={() => switchBin(false)} />;
    const count = m.selected.length;
    const total = m.rows.length;
    const empty = m.failed ? '资料加载失败' : m.query.trim() ? '未找到相关文件' : m.id ? '当前文件夹为空' : '暂无资料';
    return (
        <section className="zl" ref={scope}>
            <header className="zl-head">
                <div>
                    <small>KNOWLEDGE LIBRARY</small>
                    <h1>资料管理</h1>
                </div>
                <Button ref={binTrigger} icon={<DeleteOutlined />} onClick={() => switchBin(true)}>
                    回收站
                    <span className="zl-badge" title={trashCount == null ? '回收站数量待接入' : undefined}>
                        {trashCount ?? '—'}
                    </span>
                </Button>
            </header>
            <section className="zl-sheet">
                <Trail library={m} />
                <Toolbar
                    library={m}
                    open={open}
                    clear={() => {
                        m.select([]);
                        scope.current?.querySelector<HTMLInputElement>('thead input')?.focus({ preventScroll: true });
                    }}
                />
                {m.searchMode && <div className="zl-context">跨目录搜索结果 · 点击「定位」打开所在目录</div>}
                {deletionResult && (
                    <div className="zl-result" role="status">
                        <div>{deletionResult}</div>
                        <Button type="text" aria-label="关闭" onClick={() => feedback('')}>
                            ×
                        </Button>
                    </div>
                )}
                {receipt && (
                    <div className="zl-result zl-move-result" role="status">
                        <div>
                            <strong>
                                移动完成，成功 {receipt.success} 项，失败 {receipt.failed.length} 项，跳过{' '}
                                {receipt.skipped.length} 项
                            </strong>
                            <Button type="text" onClick={() => report(undefined)}>
                                关闭
                            </Button>
                        </div>
                        {receipt.success > 0 && (
                            <div>
                                <span>已移动至 {['全部资料', ...receipt.target.map((x) => x.name)].join(' / ')}</span>
                                <Button type="link" onClick={() => m.go(receipt.target)}>
                                    查看目标目录
                                </Button>
                            </div>
                        )}
                        {[...receipt.failed, ...receipt.skipped].map((s, i) => (
                            <p key={i}>{s}</p>
                        ))}
                    </div>
                )}
                {m.notice && <p role="alert">{m.notice}</p>}
                <div className="zl-scroll">
                    {!m.failed && (
                        <table aria-label="资料列表">
                            <colgroup>
                                {['44px', 'auto', '15%', '15%', '14%', '9%', m.searchMode ? '150px' : '130px'].map(
                                    (width, i) => (
                                        <col key={i} style={{ width }} />
                                    ),
                                )}
                            </colgroup>
                            <thead>
                                <tr>
                                    <th>
                                        <Checkbox
                                            aria-label="全选当前页"
                                            disabled={!m.visible.length}
                                            checked={!!count && count === m.visible.length}
                                            indeterminate={count > 0 && count < m.visible.length}
                                            onChange={(event) =>
                                                m.select(event.target.checked ? m.visible.map(keyOf) : [])
                                            }
                                        />
                                    </th>
                                    <th>名称</th>
                                    <th>所属学习路线</th>
                                    <th>关联课程</th>
                                    <Sorter library={m} field="updated_at" label="更新日期" />
                                    <Sorter library={m} field="size_bytes" label="大小" />
                                    <th>操作</th>
                                </tr>
                            </thead>
                            <tbody>
                                {m.visible.map((item) => (
                                    <ItemRow
                                        key={keyOf(item)}
                                        item={item}
                                        library={m}
                                        open={open}
                                        location={m.searchMode ? locationOf(item) : undefined}
                                    />
                                ))}
                            </tbody>
                        </table>
                    )}
                    {!m.visible.length && (
                        <div className="zl-empty" role="status">
                            <Empty
                                image={m.failed ? Empty.PRESENTED_IMAGE_DEFAULT : Empty.PRESENTED_IMAGE_SIMPLE}
                                description={m.loading && !m.refreshing ? '加载中…' : empty}
                            >
                                {(!m.loading || m.refreshing) &&
                                    (m.failed ? (
                                        <Button disabled={m.loading} onClick={m.refreshList}>
                                            重试
                                        </Button>
                                    ) : m.searchMode ? (
                                        <Button onClick={() => m.search('')}>清空搜索</Button>
                                    ) : (
                                        <Space wrap>
                                            <CreateActions library={m} open={open} compact />
                                        </Space>
                                    ))}
                            </Empty>
                        </div>
                    )}
                </div>
                <footer className="zl-foot">
                    <span>
                        {m.searchMode
                            ? '共找到 ' + total + ' 份文件'
                            : '共 ' +
                              total +
                              ' 条（' +
                              m.folderCount +
                              ' 个文件夹，' +
                              (total - m.folderCount) +
                              ' 份文件）'}
                    </span>
                    <Pagination page={m.current} totalPages={m.totalPages} onChange={m.flip} />
                </footer>
            </section>
            {dialog?.action === 'upload' && (
                <UploadDialog
                    path={m.path}
                    close={() => setDialog(undefined)}
                    done={(path, saved) => {
                        setDialog(undefined);
                        m.saved(path, saved);
                        void message.success('文件已上传');
                    }}
                />
            )}
            {dialog?.action === 'view' && 'file_id' in dialog.items[0] && (
                <DocumentDialog
                    initial={dialog.items[0]}
                    canWrite={m.filesAllowed}
                    close={() => setDialog(undefined)}
                    changed={m.refresh}
                    relocated={m.saved}
                    remove={(file, dirty) => confirmDelete({ items: [file], dirty, batch: false })}
                />
            )}
            {dialog?.action === 'move' && (
                <MoveDialog
                    items={dialog.items}
                    close={() => setDialog(undefined)}
                    done={(result, rest) => {
                        setDialog(undefined);
                        report(result);
                        m.select(rest);
                        if (result.success) m.refresh();
                    }}
                />
            )}
            {deletion && (
                <DeleteDialog
                    pending={deletion}
                    service={service}
                    close={() => confirmDelete(undefined)}
                    done={(results) => {
                        const completed = results.filter((x) => x.state === 'success').map((x) => x.id);
                        m.select((old) => old.filter((key) => !completed.includes(key)));
                        feedback(
                            '删除完成，' +
                                summarize(results) +
                                ' ' +
                                results
                                    .map((x) => x.reason)
                                    .filter(Boolean)
                                    .join('、'),
                        );
                        if (completed.length) {
                            report(undefined);
                            setDialog(undefined);
                            m.refresh();
                        }
                        confirmDelete(undefined);
                    }}
                />
            )}
            {dialog && (dialog.action === 'edit' || dialog.action === 'folder') && (
                <FolderDialog
                    path={m.path}
                    folder={dialog.items[0] && 'name' in dialog.items[0] ? dialog.items[0] : undefined}
                    close={() => setDialog(undefined)}
                    done={(target, saved) => {
                        setDialog(undefined);
                        m.saved(target, saved);
                        void message.success(dialog.action === 'edit' ? '文件夹已更新' : '文件夹已创建');
                    }}
                />
            )}
        </section>
    );
}
