// 回收站独立管理跨页勾选。无服务时显示待接入，不伪造列表、期限或清理结果。
import { useState, useEffect } from 'react';
import { Button, Checkbox, Input } from 'antd';
import { DeleteOutlined, ArrowLeftOutlined, InfoCircleOutlined, ExclamationCircleOutlined } from '@ant-design/icons';
import { AdminSearchInput } from '../../../shared/AdminSearchInput';
import { AdminModal } from '../../../shared/AdminModal';
import { Pagination } from '../../../shared/Pagination';
import { usePageLeave } from '../../../shared/usePageLeave';
import { BatchInventory, FileGlyph, SortHeader } from './Rows';
import { RestoreDialog } from './RestoreDialog';
import { PAGE_SIZE } from './folders';
import { errorText, formatSize, folderSummary, nameOf } from './data';
import { reconcile, summarize, type Outcome, type Removed, type RecycleService } from './recycle';

type Mode = 'review' | 'restore' | 'permanent' | 'empty';
type Scope = { mode: Mode; items: Removed[]; batch: boolean };

function DestroyDialog({
    scope,
    close,
    submit,
    available,
}: {
    scope: Scope;
    close: () => void;
    submit: () => Promise<void>;
    available: boolean;
}) {
    const all = scope.mode === 'empty';
    const [word, type] = useState(''),
        [error, show] = useState(''),
        [busy, lock] = useState(false);
    usePageLeave(false, busy);
    const blocked = !available || (all && word !== '清空回收站');
    return (
        <AdminModal
            mask={{ closable: false }}
            open
            title={all ? '清空回收站' : '彻底删除'}
            className="zl-dialog"
            width={all ? 460 : 560}
            okText={all ? '确认清空' : '彻底删除'}
            cancelText="取消"
            confirmLoading={busy}
            okButtonProps={{ danger: true, disabled: blocked }}
            cancelButtonProps={{ disabled: busy }}
            onCancel={() => {
                if (!busy) close();
            }}
            onOk={async () => {
                if (busy || blocked) return;
                lock(true);
                try {
                    await submit();
                } catch (e) {
                    show(errorText(e));
                    lock(false);
                }
            }}
        >
            <div className="zl-fields">
                {all && scope.items.length > 0 && (
                    <BatchInventory
                        all
                        removed
                        items={scope.items.map((entry) => entry.item)}
                        locationOf={(_, i) => scope.items[i].original}
                    />
                )}
                <span>{all ? '将清空整个回收站，包含未勾选及未显示的项目。' : '确认彻底删除所选资料吗？'}</span>
                {!all &&
                    scope.items.map((x) => (
                        <div key={x.id}>
                            {nameOf(x.item)} · {x.original}
                        </div>
                    ))}
                <span className="zl-warning">
                    <ExclamationCircleOutlined />
                    此操作无法撤销，删除后无法还原。
                </span>
                {all && (
                    <label className="zl-field">
                        请输入「清空回收站」以确认
                        <Input
                            placeholder="清空回收站"
                            value={word}
                            disabled={busy}
                            onChange={(e) => type(e.target.value)}
                        />
                    </label>
                )}
                {!available && <div role="alert">清空回收站接口待接入。</div>}
                {error && <div role="alert">{error}</div>}
            </div>
        </AdminModal>
    );
}

function remaining(date: string) {
    const diff = Date.parse(date) - Date.now();
    if (!Number.isFinite(diff)) return '—';
    if (diff < 86400000) return <span className="zl-red">今日到期 · 不足 1 天</span>;
    return Math.ceil(diff / 86400000) + ' 天';
}

// 所有操作均以已加载的删除记录标识为准。清空操作显式使用整个回收站范围。
export function RecyclePage({ service, back }: { service?: RecycleService; back: () => void }) {
    const [data, set] = useState<Removed[]>(),
        [failure, show] = useState(''),
        [rev, reload] = useState(0);
    const [query, search] = useState(''),
        [page, flip] = useState(1),
        [selected, choose] = useState<string[]>([]);
    const [order, sort] = useState(-1),
        [scope, open] = useState<Scope>(),
        [report, reply] = useState('');
    useEffect(() => {
        if (!service) return;
        const controller = new AbortController();
        void service
            .list(controller.signal)
            .then((items) => {
                if (!controller.signal.aborted) {
                    set(items);
                    choose((old) => old.filter((id) => items.some((x) => x.id === id)));
                }
            })
            .catch((e) => {
                if (!controller.signal.aborted) show(errorText(e));
            });
        return () => controller.abort();
    }, [service, rev]);
    const rows = (data ?? []).filter((x) => nameOf(x.item).toLowerCase().includes(query.trim().toLowerCase()));
    rows.sort((a, b) => order * (Date.parse(a.at) - Date.parse(b.at)));
    const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE)),
        index = Math.min(page, pages);
    const visible = rows.slice((index - 1) * PAGE_SIZE, index * PAGE_SIZE);
    const chosen = rows.filter((x) => selected.includes(x.id));
    const local = visible.filter((x) => selected.includes(x.id)).length;
    function toggle(group: Removed[], checked: boolean) {
        const ids = group.map((x) => x.id);
        choose((old) => (checked ? [...new Set([...old, ...ids])] : old.filter((id) => !ids.includes(id))));
    }
    function close() {
        open(undefined);
    }
    function finish(next: Outcome[], action: string) {
        const successful = next.filter((x) => x.state === 'success').map((x) => x.id);
        choose((old) => old.filter((id) => !successful.includes(id)));
        reply(
            action +
                '完成，' +
                summarize(next) +
                ' ' +
                next
                    .map((x) => x.reason)
                    .filter(Boolean)
                    .join('、'),
        );
        close();
        reload((n) => n + 1);
    }
    const noRows = !service
        ? '回收站接口待接入'
        : failure
          ? '资料加载失败'
          : !data
            ? '加载中…'
            : query
              ? '未找到相关资料'
              : '回收站为空';
    return (
        <section className="zl zl-bin">
            <header className="zl-head">
                <div>
                    <small>KNOWLEDGE LIBRARY</small>
                    <h1>回收站</h1>
                </div>
                <Button autoFocus icon={<ArrowLeftOutlined />} onClick={back}>
                    返回资料管理
                </Button>
            </header>
            <section className="zl-sheet">
                <div className="zl-retention">
                    <InfoCircleOutlined />
                    <span>
                        删除的资料保留 <b>30 天</b>，到期后自动清除。还原文件夹时会一并恢复其中的资料。
                    </span>
                </div>
                <div className="zl-bar">
                    <AdminSearchInput
                        placeholder="搜索文件或文件夹"
                        aria-label="搜索文件或文件夹"
                        value={query}
                        onQuery={(s) => {
                            search(s);
                            choose([]);
                            flip(1);
                        }}
                    />
                    <div className="zl-actions">
                        {!!chosen.length && (
                            <>
                                <Button onClick={() => open({ items: chosen, mode: 'review', batch: true })}>
                                    查看已选 {chosen.length} 项
                                </Button>
                                <Button onClick={() => choose([])}>清除全部勾选</Button>
                                <Button onClick={() => open({ items: chosen, mode: 'restore', batch: true })}>
                                    批量还原
                                </Button>
                                <Button danger onClick={() => open({ items: chosen, mode: 'permanent', batch: true })}>
                                    批量彻底删除
                                </Button>
                            </>
                        )}
                        <Button
                            danger
                            icon={<DeleteOutlined />}
                            disabled={!!service && !data?.length}
                            onClick={() => open({ items: data ?? [], mode: 'empty', batch: true })}
                        >
                            清空回收站
                        </Button>
                    </div>
                </div>
                {!!chosen.length && (
                    <p>
                        跨页已选 {chosen.length} 项（本页 {local} 项，其他页 {chosen.length - local} 项） ·
                        表头仅选当前页
                    </p>
                )}
                {report && <p role="status">{report}</p>}
                <div className="zl-scroll">
                    <table aria-label="回收站">
                        <colgroup>
                            {['4%', '25%', '19%', '15%', '10%', '11%', '16%'].map((width, i) => (
                                <col key={i} style={{ width }} />
                            ))}
                        </colgroup>
                        <thead>
                            <tr>
                                <th>
                                    <Checkbox
                                        aria-label="全选当前页"
                                        disabled={!visible.length}
                                        checked={!!local && local === visible.length}
                                        indeterminate={local > 0 && local < visible.length}
                                        onChange={(e) => toggle(visible, e.target.checked)}
                                    />
                                </th>
                                <th>名称</th>
                                <th>原所在位置</th>
                                <SortHeader
                                    label="删除时间"
                                    direction={order}
                                    onSort={() => {
                                        sort(-order);
                                        flip(1);
                                    }}
                                />
                                <th>删除人</th>
                                <th>剩余时间</th>
                                <th>操作</th>
                            </tr>
                        </thead>
                        <tbody>
                            {visible.map((x) => (
                                <tr key={x.id} className={selected.includes(x.id) ? 'zl-checked' : ''}>
                                    <td>
                                        <Checkbox
                                            aria-label={'选择 ' + nameOf(x.item)}
                                            checked={selected.includes(x.id)}
                                            onChange={(e) => toggle([x], e.target.checked)}
                                        />
                                    </td>
                                    <td>
                                        <div className="zl-name">
                                            <FileGlyph item={x.item} />
                                            <span>
                                                <b title={nameOf(x.item)}>{nameOf(x.item)}</b>
                                                <small>
                                                    {'name' in x.item
                                                        ? folderSummary(x.item)
                                                        : formatSize(x.item.size_bytes)}
                                                </small>
                                            </span>
                                        </div>
                                    </td>
                                    <td>
                                        <span className="zl-bin-path" title={x.original}>
                                            {x.original}
                                        </span>
                                    </td>
                                    <td>{x.at.slice(0, 16).replace('T', ' ')}</td>
                                    <td>{x.by}</td>
                                    <td title={'到期时间 ' + x.expires}>{remaining(x.expires)}</td>
                                    <td>
                                        <div className="zl-links">
                                            <button onClick={() => open({ items: [x], mode: 'restore', batch: false })}>
                                                还原
                                            </button>
                                            <button
                                                className="zl-red"
                                                onClick={() => open({ items: [x], mode: 'permanent', batch: false })}
                                            >
                                                彻底删除
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                            {!visible.length && (
                                <tr>
                                    <td colSpan={7}>
                                        {noRows}
                                        {query && (
                                            <Button
                                                type="link"
                                                onClick={() => {
                                                    search('');
                                                    choose([]);
                                                    flip(1);
                                                }}
                                            >
                                                清空搜索
                                            </Button>
                                        )}
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
                <footer className="zl-foot">
                    <span>共 {data ? rows.length : '—'} 项</span>
                    <Pagination page={index} totalPages={pages} onChange={flip} />
                </footer>
            </section>
            {scope?.mode === 'review' && (
                <AdminModal
                    mask={{ closable: false }}
                    open
                    title="查看已选"
                    className="zl-dialog"
                    onCancel={close}
                    footer={<Button onClick={close}>关闭</Button>}
                >
                    {chosen.map((x) => (
                        <p key={x.id}>
                            {nameOf(x.item)} · {x.original}
                        </p>
                    ))}
                </AdminModal>
            )}
            {scope?.mode === 'restore' && service && (
                <RestoreDialog
                    items={scope.items}
                    batch={scope.batch}
                    close={close}
                    save={async (list) => {
                        finish(
                            reconcile(
                                list.map((x) => x.id),
                                await service.restore(list),
                            ),
                            '还原',
                        );
                    }}
                />
            )}
            {(scope?.mode === 'empty' || scope?.mode === 'permanent') && (
                <DestroyDialog
                    scope={scope}
                    available={!!service}
                    close={close}
                    submit={async () => {
                        if (!service) return;
                        const ids = scope.items.map((x) => x.id);
                        finish(reconcile(ids, await service.destroy(scope.mode === 'empty' ? 'all' : ids)), '彻底删除');
                    }}
                />
            )}
        </section>
    );
}
