// 按学校和专业分别维护编码列表、筛选与编辑状态。
import { useAdminSession } from '../auth/session';
import { codeService } from './codeService';
import { ExperimentOutlined, PlusOutlined } from '@ant-design/icons';
import { Alert, App, Button, Table, Tag, Result } from 'antd';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AdminColumnFilter } from '../../shared/AdminColumnFilter';
import { AdminSearchInput } from '../../shared/AdminSearchInput';
import { AdminEmptyState, AdminStatusTag } from '../../shared/AdminDisplay';
import { AdminModal } from '../../shared/AdminModal';
import { Pagination } from '../../shared/Pagination';
import { useListPosition, useViewMemory } from '../../shared/adminViewSession';
import { FilterChips } from '../../shared/RosterControls';
import { EditCode, Formula, Preview } from './CodeDialogs';
import { type Entry, type Kind, type Catalog, labels, example, nextCode, pendingNotice } from './codes';
import styles from './codes.module.css';

type View = { kind: Kind; input: string; query: string; status: string[]; page: number };
function matches(row: Entry, view: View) {
    const term = view.query.trim().toLowerCase();
    return (
        (!view.status.length || view.status.includes(row.enabled ? 'enabled' : 'disabled')) &&
        (row.name.toLowerCase().includes(term) || row.code.includes(term))
    );
}
type Dialog = { type: 'edit'; row?: Entry } | { type: 'toggle'; row: Entry } | { type: 'preview' };
const size = 20;
const statusNames: Record<string, string> = { enabled: '已启用', disabled: '已停用' };
function empty(kind: Kind): View {
    return { kind, page: 1, input: '', query: '', status: [] };
}

// 仅有正式服务返回的配置可参与列表和保存，规则举例只供预览。
export default function CodePage() {
    const { identity } = useAdminSession();
    if (identity.write_capabilities?.business_admin !== true)
        return <Result status="403" title="无权访问账号编码管理" />;
    return <CatalogPage key={identity.id} />;
}
function CatalogPage() {
    const { message } = App.useApp();
    const [stored, setStored] = useState<Catalog | null>();
    const [dialog, setDialog] = useState<Dialog>();
    const [failed, setFailed] = useState(false);
    const [retry, setRetry] = useState(0);
    const [busy, setBusy] = useState(false);
    const catalog = useRef<HTMLElement>(null);
    const writing = useRef<AbortController | null>(null);
    const { initial, remember } = useViewMemory<View>('account-codes');
    const [view, setView] = useState(initial ?? empty('school'));
    const pending = stored === null;
    const loading = stored === undefined && !failed;
    const editable = !!stored && !!codeService.save;
    function dismiss() {
        if (!writing.current) setDialog(undefined);
    }

    function scrollToList() {
        requestAnimationFrame(() => catalog.current?.scrollIntoView({ block: 'start' }));
    }
    const { kind, query, status } = view;
    const label = labels[kind];
    const rows = stored?.[kind] ?? [];
    const available = nextCode(kind, rows);
    const filtered = rows.filter((row) => matches(row, view));
    const pages = Math.max(1, Math.ceil(filtered.length / size));
    const page = Math.min(view.page, pages);
    const start = (page - 1) * size;
    useListPosition('account-codes', !loading);
    useLayoutEffect(() => remember(view), [view, remember]);
    useEffect(() => {
        const read = new AbortController();
        void codeService
            .load(read.signal)
            .then((result) => {
                if (!read.signal.aborted) setStored(result);
            })
            .catch(() => {
                if (!read.signal.aborted) setFailed(true);
            });
        return () => {
            read.abort();
            writing.current?.abort();
        };
    }, [retry]);
    async function save(row: Entry, original?: Entry) {
        if (writing.current || !stored || !codeService.save) return pendingNotice;
        const controller = new AbortController();
        writing.current = controller;
        setBusy(true);
        try {
            const result = await codeService.save({ kind, entry: row, original }, controller.signal);
            if (controller.signal.aborted) return '';
            const entry = result[kind].find((item) => item.code === row.code);
            if (!entry || entry.name !== row.name || entry.enabled !== row.enabled)
                return '未能确认保存结果，请重新读取。';
            setStored(result);
            if (!original) {
                setView({ ...empty(kind), page: 1 + Math.floor(result[kind].indexOf(entry) / size) });
                scrollToList();
            } else {
                const total = result[kind].filter((item) => matches(item, view)).length;
                setView({ ...view, page: Math.min(page, Math.max(1, Math.ceil(total / size))) });
            }
            setDialog(undefined);
            void message.success(
                row.name +
                    (dialog?.type === 'toggle' ? (row.enabled ? '已启用' : '已停用') : original ? '已保存' : '已添加'),
            );
            return '';
        } catch (e) {
            return e instanceof Error ? e.message : '保存失败，请稍后重试。';
        } finally {
            writing.current = null;
            if (!controller.signal.aborted) setBusy(false);
        }
    }

    return (
        <div className={styles.page}>
            <header className={styles.bar}>
                <h1>账号编码管理</h1>
                <div className={styles.tools + ' ' + styles.headingTools}>
                    <Button
                        type="primary"
                        className="admin-primary-gradient"
                        aria-label={'新增' + label}
                        icon={<PlusOutlined aria-hidden />}
                        title={stored && !available ? '可用编码已分配完毕' : undefined}
                        disabled={loading || failed || (!pending && (!editable || !available))}
                        onClick={() => setDialog({ type: 'edit' })}
                    >
                        新增{label}
                    </Button>
                    <nav aria-label="编码类别">
                        {(['school', 'major'] as const).map((k) => (
                            <Button
                                type="text"
                                key={k}
                                aria-pressed={k === kind}
                                className={k === kind ? 'admin-primary-gradient' : ''}
                                onClick={() => {
                                    if (k !== kind) setView(empty(k));
                                }}
                            >
                                {labels[k]}编码
                            </Button>
                        ))}
                    </nav>
                </div>
            </header>
            <section className={styles.card}>
                <div className={styles.bar}>
                    <h2>
                        账号编码规则举例 <Tag color="purple">10 位</Tag>
                    </h2>
                    <Button
                        className="admin-control"
                        aria-label="账号预览"
                        icon={<ExperimentOutlined aria-hidden />}
                        disabled={loading || failed}
                        onClick={() => setDialog({ type: 'preview' })}
                    >
                        账号预览
                    </Button>
                </div>
                <Formula
                    year="2023"
                    school={stored?.school.find((row) => row.code === '000') ?? example.school[0]}
                    major={stored?.major.find((row) => row.code === '00') ?? example.major[0]}
                    number="001"
                />
            </section>
            {failed && (
                <Alert
                    type="warning"
                    title="编码配置读取失败。"
                    action={
                        <Button
                            onClick={() => {
                                setFailed(false);
                                setRetry(retry + 1);
                            }}
                        >
                            重试
                        </Button>
                    }
                />
            )}
            <section ref={catalog} className={styles.catalog + ' roster-panel'} aria-label={label + '编码列表'}>
                <div className={styles.bar}>
                    <AdminSearchInput
                        key={kind}
                        aria-label={'搜索' + label + '名称、编码'}
                        placeholder={'搜索' + label + '名称、编码'}
                        value={view.input}
                        onQuery={(input) =>
                            setView(input ? { ...view, input } : { ...view, input, query: '', page: 1 })
                        }
                        searchLabel={'查询' + label + '编码'}
                        onSearch={(text) => setView({ ...view, query: text.trim(), page: 1 })}
                    />
                    <div className={styles.tools + ' admin-controls'}>
                        <span>
                            筛选结果 <b>{stored ? filtered.length : '—'}</b> {kind === 'school' ? '所' : '个'}
                        </span>
                        <Button onClick={() => setView(empty(kind))}>清空筛选</Button>
                    </div>
                </div>
                <FilterChips
                    separator=" · "
                    items={[
                        ['关键词', query, () => setView({ ...view, input: '', query: '', page: 1 })],
                        ...status.map((v): [string, string, () => void] => [
                            '状态',
                            statusNames[v],
                            () => setView({ ...view, status: status.filter((k) => k !== v), page: 1 }),
                        ]),
                    ]}
                />
                <Table<Entry>
                    key={kind}
                    className="roster-table"
                    size="middle"
                    rowKey="code"
                    tableLayout="fixed"
                    scroll={{ x: 760 }}
                    pagination={false}
                    dataSource={filtered.slice(start, start + size)}
                    loading={loading}
                    locale={{
                        emptyText: pending ? (
                            <div role="status">{pendingNotice}</div>
                        ) : failed ? (
                            '读取失败'
                        ) : (
                            <AdminEmptyState label={rows.length ? label : label + '编码'} filtered={!!rows.length} />
                        ),
                    }}
                    columns={[
                        { title: '序号', align: 'center', width: '8%', render: (_, __, i) => start + i + 1 },
                        {
                            title: label + '名称',
                            dataIndex: 'name',
                            width: '26.5%',
                            render: (_, row) => <b>{row.name}</b>,
                        },
                        {
                            title: label + '编码',
                            align: 'center',
                            width: '15.6%',
                            render: (_, row) => <span className={styles.code}>{row.code}</span>,
                        },
                        {
                            title: '关联成员',
                            align: 'center',
                            width: '15.6%',
                            render: (_, row) => (row.associated === undefined ? '—' : row.associated + ' 人'),
                        },
                        {
                            title: (
                                <AdminColumnFilter
                                    label="状态"
                                    options={statusNames}
                                    selected={status}
                                    apply={(values) => setView({ ...view, status: values, page: 1 })}
                                />
                            ),
                            align: 'center',
                            width: '15.6%',
                            render: (_, row) => <AdminStatusTag enabled={row.enabled} />,
                        },
                        {
                            title: '操作',
                            align: 'center',
                            width: '18.7%',
                            render: (_, row) => (
                                <>
                                    <Button
                                        disabled={!editable || busy}
                                        type="link"
                                        autoInsertSpace={false}
                                        onClick={() => setDialog({ type: 'edit', row })}
                                    >
                                        编辑
                                    </Button>
                                    <Button
                                        disabled={!editable || busy}
                                        type="link"
                                        autoInsertSpace={false}
                                        danger={row.enabled}
                                        data-admin-remove={row.enabled}
                                        onClick={() => setDialog({ type: 'toggle', row })}
                                    >
                                        {row.enabled ? '停用' : '启用'}
                                    </Button>
                                </>
                            ),
                        },
                    ]}
                />
                <footer className={styles.bar}>
                    共 {stored ? filtered.length : '—'} 条
                    <Pagination
                        label={label + '编码分页'}
                        page={page}
                        totalPages={pages}
                        onChange={(n) => {
                            setView({ ...view, page: n });
                            scrollToList();
                        }}
                    />
                </footer>
            </section>

            {dialog?.type === 'edit' && (
                <EditCode
                    kind={kind}
                    rows={rows}
                    original={dialog.row}
                    pending={!editable}
                    busy={busy}
                    close={dismiss}
                    save={(row) => save(row, dialog.row)}
                />
            )}
            {dialog?.type === 'preview' && <Preview data={stored ?? example} pending={pending} close={dismiss} />}
            {dialog?.type === 'toggle' && (
                <AdminModal
                    open
                    width={520}
                    title={(dialog.row.enabled ? '停用' : '启用') + label}
                    closable={!busy}
                    keyboard={!busy}
                    confirmLoading={busy}
                    cancelText="取消"
                    cancelButtonProps={{ autoInsertSpace: false, disabled: busy }}
                    okText={dialog.row.enabled ? '确认停用' : '确认启用'}
                    okType={dialog.row.enabled ? 'default' : 'primary'}
                    okButtonProps={{ danger: dialog.row.enabled, disabled: !editable || busy }}
                    onCancel={dismiss}
                    onOk={async () => {
                        const error = await save({ ...dialog.row, enabled: !dialog.row.enabled }, dialog.row);
                        if (error) void message.error(error);
                    }}
                >
                    <h3>
                        确认{dialog.row.enabled ? '停用' : '启用'}「{dialog.row.name}」？
                    </h3>
                    <div className={styles.info}>
                        {label}编码　<b>{dialog.row.code}</b>　　 关联成员　
                        <b>{dialog.row.associated === undefined ? '—' : dialog.row.associated + ' 人'}</b>
                    </div>
                    <p>
                        {dialog.row.enabled
                            ? '停用后，生成账号时将无法选择该' + label + '。已有成员和历史账号不受影响。'
                            : '启用后，生成账号时可以重新选择该' + label + '。'}
                    </p>
                </AdminModal>
            )}
        </div>
    );
}
