// 适用成员在独立子页编辑。筛选、页内勾选和最终待保存名单相互独立。
import { ArrowLeftOutlined } from '@ant-design/icons';
import { Alert, Button, Checkbox, Spin } from 'antd';
import { useLayoutEffect, useRef, useState } from 'react';
import { AdminColumnFilter } from '../../shared/AdminColumnFilter';
import { AdminModal } from '../../shared/AdminModal';
import { AdminSearchInput } from '../../shared/AdminSearchInput';
import { Pagination } from '../../shared/Pagination';
import { belongs } from '../auth/memberRoster';
import {
    memberFields,
    memberValues,
    useMemberMajors,
    useRouteMembers,
    type Field,
    type Member,
    type Reader,
} from './hooks/useRouteMembers';
import './route-members.css';

const pageSize = 20;
const scopeLabels = { all: '全部成员', here: '本路线成员', changed: '待变更成员' };
const fields = Object.keys(memberFields) as Field[];
type Scope = keyof typeof scopeLabels;

// 仅当前范围和当前页可勾选。切换来源后，其他来源的待转入、待移出仍参与最终总数。
export default function SharedRouteRecipientsDialog(props: Reader) {
    const { routeName, routeId, canWrite, onClose } = props;
    const {
        base,
        all,
        current,
        changes,
        changed,
        incoming,
        outgoing,
        transfers,
        selected,
        live,
        dialog,
        setDialog,
        change,
        isLocked,
        canSave,
        save,
        error,
        notice,
        loading,
        saving,
        limit,
        retry,
        back,
    } = useRouteMembers(props);
    const [camp, setCamp] = useState(false);
    const [scope, setScope] = useState<Scope>('all');
    const [query, setQuery] = useState('');
    const [filters, setFilters] = useState<Partial<Record<Field, string[]>>>({});
    const [page, setPage] = useState(1);
    const [checked, setChecked] = useState<string[]>([]);
    const [filterMajors, setFilterMajors] = useState(false);
    const card = useRef<HTMLDivElement>(null);
    const alert = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const container = document.querySelector('[data-admin-scroll]');
        const previous = container?.scrollTop ?? 0;
        container?.scrollTo({ top: 0 });
        return () => container?.scrollTo({ top: previous });
    }, []);
    useLayoutEffect(() => {
        if (error) alert.current?.scrollIntoView({ block: 'center' });
    }, [error]);

    const source = all.filter((row) => row.record && belongs(row.record, camp ? 'camp' : 'association'));
    const matches = source.filter(
        (row) =>
            (scope === 'all' || (scope === 'here' ? current.has(row.student_id) : changes.has(row.student_id))) &&
            [row.name, row.account].some((value) =>
                value.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
            ) &&
            fields.every(
                (key) =>
                    key === 'major' ||
                    !filters[key]?.length ||
                    memberValues(row, key, camp).some((value) => filters[key]?.includes(value)),
            ),
    );
    const top = (Math.min(Math.max(Math.ceil(matches.length / pageSize), 1), page) - 1) * pageSize;
    const majors = useMemberMajors(filterMajors ? source : matches.slice(top, top + pageSize), !loading);
    function values(row: Member, key: Field) {
        const major = majors.values.get(row.student_id);
        return key === 'major' && major ? [major] : memberValues(row, key, camp);
    }
    const rows = matches.filter(
        (row) => !filters.major?.length || values(row, 'major').some((v) => filters.major!.includes(v)),
    );
    const pages = Math.max(1, Math.ceil(rows.length / pageSize));
    const active = Math.min(page, pages);
    const offset = (active - 1) * pageSize;
    const visible = rows.slice(offset, offset + pageSize);
    const available = visible.filter((row) => !isLocked(row));
    const picked = available.filter((row) => checked.includes(row.student_id));
    const canAdd = picked.filter((row) => !current.has(row.student_id) && !changes.has(row.student_id));
    const canDrop = picked.filter((row) => current.has(row.student_id) && !changes.has(row.student_id));
    const canUndo = picked.filter((row) => changes.has(row.student_id));
    const reset = () => {
        setChecked([]);
        setPage(1);
    };
    const clear = () => {
        setFilters({});
        setQuery('');
        setScope('all');
        setFilterMajors(false);
        reset();
    };
    const apply = (key: Field, selection: string[]) => {
        setFilters({ ...filters, [key]: selection });
        reset();
    };
    const mark = (list: Member[], undo = false) => {
        change(list, undo);
        setChecked([]);
    };
    const scopeName = camp ? '卓工训练营成员' : '深大协会成员';
    const hasFilter = !!query || fields.some((key) => filters[key]?.length);
    const missing = all.some((row) => !row.record);
    const savingList = dialog === 'save';

    return (
        <section aria-label="适用成员" className="lr-members-page">
            <header className="rm-top">
                <h1>适用成员</h1>
                <Button data-admin-back="" icon={<ArrowLeftOutlined aria-hidden />} disabled={saving} onClick={back}>
                    返回学习路线
                </Button>
            </header>
            <div className="rm-source">
                <div>
                    当前路线 <strong>{routeName}</strong>
                    {base && <span className="rm-badge">{live ? '已发布' : '未发布'}</span>}
                </div>
                <div role="group" className="rm-switch rm-origin" aria-label="成员来源">
                    {['深大协会成员', '卓工训练营成员'].map((title, index) => (
                        <Button
                            type={scopeName === title ? 'primary' : 'text'}
                            key={title}
                            aria-pressed={scopeName === title}
                            onClick={() => {
                                if (camp !== Boolean(index)) {
                                    setCamp(Boolean(index));
                                    clear();
                                }
                            }}
                        >
                            {title}
                        </Button>
                    ))}
                </div>
            </div>
            <div ref={alert} hidden={!error && !notice && !missing && !majors.failed}>
                {error && (
                    <Alert
                        type="error"
                        title={error}
                        action={
                            <Button
                                onClick={() => {
                                    setChecked([]);
                                    retry();
                                }}
                            >
                                重新读取
                            </Button>
                        }
                    />
                )}
                {notice && <Alert type="info" title={notice} />}
                {missing && <Alert type="warning" title="部分成员未取得所属分类，名单总数仍包含这些成员。" />}
                {majors.failed && (
                    <Alert
                        type="warning"
                        title="部分专业暂时无法读取。"
                        action={<Button onClick={majors.reload}>重试</Button>}
                    />
                )}
            </div>
            <div className="rm-card" ref={card}>
                <div className="rm-toolbar">
                    <AdminSearchInput
                        value={query}
                        aria-label="搜索姓名或账号"
                        placeholder="搜索姓名、账号"
                        onQuery={(value) => {
                            setQuery(value);
                            reset();
                        }}
                    />
                    <div className="rm-switch" role="group" aria-label="成员范围">
                        {(Object.keys(scopeLabels) as Scope[]).map((key) => (
                            <Button
                                key={key}
                                type={scope === key ? 'primary' : 'text'}
                                aria-pressed={scope === key}
                                onClick={() => {
                                    setScope(key);
                                    reset();
                                }}
                            >
                                {scopeLabels[key]}
                            </Button>
                        ))}
                    </div>
                    {picked.length > 0 && (
                        <>
                            <span>已选 {picked.length} 人</span>
                            {!!canAdd.length && <Button onClick={() => mark(canAdd)}>批量转入</Button>}
                            {!!canDrop.length && (
                                <Button danger onClick={() => mark(canDrop)}>
                                    批量移出
                                </Button>
                            )}
                            {!!canUndo.length && <Button onClick={() => mark(canUndo, true)}>撤销变更</Button>}
                        </>
                    )}
                    <span className="rm-count">
                        筛选结果 <b>{base ? rows.length : '—'}</b> 人
                    </span>
                    <Button onClick={clear}>清空筛选</Button>
                </div>
                {hasFilter && (
                    <div className="roster-chips" role="group" aria-label="当前筛选条件">
                        {query && (
                            <button
                                onClick={() => {
                                    setQuery('');
                                    reset();
                                }}
                            >
                                关键词：{query} ×
                            </button>
                        )}
                        {fields.flatMap(
                            (key) =>
                                filters[key]?.map((value) => (
                                    <button
                                        key={key + value}
                                        onClick={() =>
                                            apply(
                                                key,
                                                filters[key]!.filter((v) => v !== value),
                                            )
                                        }
                                    >
                                        {memberFields[key]}：{value} ×
                                    </button>
                                )) ?? [],
                        )}
                    </div>
                )}
                <div className="rm-table">
                    <table aria-label="适用成员名单">
                        <colgroup>
                            {['46px', '48px', '15%', '16%', '16%', '11%', '12%', '12%', '12%'].map((width, i) => (
                                <col key={i} style={{ width }} />
                            ))}
                        </colgroup>
                        <thead>
                            <tr>
                                <th>
                                    <Checkbox
                                        aria-label="全选本页"
                                        disabled={!available.length}
                                        checked={!!picked.length && picked.length === available.length}
                                        indeterminate={!!picked.length && picked.length < available.length}
                                        onChange={(event) =>
                                            setChecked(
                                                event.target.checked ? available.map((row) => row.student_id) : [],
                                            )
                                        }
                                    />
                                </th>
                                <th>序号</th>
                                <th>姓名／账号</th>
                                {fields.map((key) => {
                                    const choices = [...new Set(source.flatMap((row) => values(row, key)))].sort(
                                        (a, b) => a.localeCompare(b, 'zh-CN', { numeric: true }),
                                    );
                                    return (
                                        <th
                                            key={key}
                                            onClickCapture={key === 'major' ? () => setFilterMajors(true) : undefined}
                                        >
                                            <AdminColumnFilter
                                                label={memberFields[key]}
                                                selected={filters[key] ?? []}
                                                options={Object.fromEntries(choices.map((v) => [v, v]))}
                                                apply={(v) => apply(key, v)}
                                            />
                                            {key === 'major' && filterMajors && majors.loading && <Spin size="small" />}
                                        </th>
                                    );
                                })}
                                <th>操作</th>
                            </tr>
                        </thead>
                        <tbody>
                            {visible.map((row, i) => {
                                const id = row.student_id;
                                const here = current.has(id);
                                const pending = changes.get(id);
                                const restricted = !here && !!row.route_id && !live;
                                return (
                                    <tr key={id} data-selected={checked.includes(id)}>
                                        <td>
                                            <Checkbox
                                                aria-label={'选择' + row.name}
                                                disabled={isLocked(row)}
                                                checked={checked.includes(id)}
                                                onChange={(event) =>
                                                    setChecked(
                                                        event.target.checked
                                                            ? [...checked, id]
                                                            : checked.filter((value) => value !== id),
                                                    )
                                                }
                                            />
                                        </td>
                                        <td>{offset + i + 1}</td>
                                        <td>
                                            {row.name}
                                            <small>{row.account}</small>
                                        </td>
                                        {fields.map((key) => (
                                            <td key={key}>
                                                {key === 'identity'
                                                    ? values(row, key).map((role) => (
                                                          <span key={role} className="rm-badge">
                                                              {role}
                                                          </span>
                                                      ))
                                                    : values(row, key).join('、') || '—'}
                                            </td>
                                        ))}
                                        <td>
                                            {pending ? (
                                                <>
                                                    <span data-action={pending.target}>待{pending.target}</span>{' '}
                                                    <button onClick={() => mark([row], true)}>撤销</button>
                                                </>
                                            ) : !canWrite ? (
                                                here ? (
                                                    '已转入'
                                                ) : (
                                                    '—'
                                                )
                                            ) : restricted ? (
                                                <span className="rm-muted" title={row.route_name ?? undefined}>
                                                    发布后可转入
                                                </span>
                                            ) : (
                                                <button
                                                    disabled={isLocked(row)}
                                                    data-action={here ? '移出' : '转入'}
                                                    title={
                                                        row.route_id && row.route_id !== routeId
                                                            ? '来自 ' + (row.route_name || row.route_id)
                                                            : undefined
                                                    }
                                                    onClick={() => mark([row])}
                                                >
                                                    {here ? '移出' : '转入'}
                                                </button>
                                            )}
                                        </td>
                                    </tr>
                                );
                            })}
                            {!visible.length && (
                                <tr>
                                    <td colSpan={9}>
                                        {loading ? (
                                            <Spin />
                                        ) : (
                                            <div className="rm-empty">
                                                <span>
                                                    {scope === 'changed'
                                                        ? '当前范围内没有待变更成员'
                                                        : '没有符合条件的成员'}
                                                </span>
                                                {hasFilter && (
                                                    <Button type="link" onClick={clear}>
                                                        清空筛选
                                                    </Button>
                                                )}
                                            </div>
                                        )}
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
                <div className="rm-paging">
                    共 {rows.length} 条
                    <Pagination
                        label="适用成员分页"
                        page={active}
                        totalPages={pages}
                        onChange={(n) => {
                            setPage(n);
                            setChecked([]);
                            requestAnimationFrame(() => card.current?.scrollIntoView({ block: 'start' }));
                        }}
                    />
                </div>
            </div>
            <footer className="rm-footer">
                <div role="status">
                    <span>
                        当前成员 <b>{base ? current.size : '—'}</b> 人
                    </span>
                    <span>
                        待转入 <b data-action="转入">{incoming.length ? '+' + incoming.length : 0}</b> 人
                    </span>
                    <span>
                        待移出 <b data-action="移出">{outgoing.length ? '-' + outgoing.length : 0}</b> 人
                    </span>
                    <span>
                        保存后 <b>{base ? selected.length : '—'}</b> 人
                    </span>
                    {selected.length > limit && <span role="alert">每条路线最多 {limit} 人</span>}
                </div>
                <Button type="primary" disabled={!canSave} onClick={() => setDialog('save')}>
                    保存名单
                </Button>
            </footer>
            {dialog && (
                <AdminModal
                    open
                    width={savingList ? 610 : 440}
                    title={!savingList ? '放弃名单修改？' : transfers.length ? '确认转入并保存' : '确认保存名单'}
                    cancelText="取消"
                    okText={!savingList ? '放弃并返回' : transfers.length ? '确认转入并保存' : '确认保存'}
                    okButtonProps={{ disabled: savingList && !canSave, danger: !savingList }}
                    okType={savingList ? 'primary' : 'default'}
                    onCancel={() => {
                        if (!saving) setDialog(undefined);
                    }}
                    onOk={() => (savingList ? void save() : onClose())}
                    confirmLoading={saving}
                    mask={{ closable: false }}
                    keyboard={!saving}
                    closable={!saving}
                    cancelButtonProps={{ disabled: saving }}
                >
                    {!savingList ? (
                        <p>还有 {changes.size} 人的变更未保存，返回将丢弃这些变更。</p>
                    ) : (
                        <>
                            <p>
                                目标路线　<strong>{routeName}</strong>
                            </p>
                            <p>
                                当前 {current.size} 人，转入 {incoming.length} 人，移出 {outgoing.length} 人，保存后共{' '}
                                {selected.length} 人。
                            </p>
                            {!!transfers.length && (
                                <Alert
                                    type="warning"
                                    title={
                                        '其中 ' +
                                        transfers.length +
                                        ' 人将退出原路线，失去原路线访问权限，已有学习进度保留。'
                                    }
                                />
                            )}
                            <ul className="rm-review">
                                {changed.map((row) => {
                                    const remove = current.has(row.student_id);
                                    return (
                                        <li key={row.student_id}>
                                            <div>
                                                {row.name}
                                                <small>{row.account}</small>
                                            </div>
                                            <div>
                                                {remove
                                                    ? '从本路线移出'
                                                    : row.route_id || row.route_name
                                                      ? '原路线：' + (row.route_name || row.route_id)
                                                      : '未分配'}
                                            </div>
                                            <span data-remove={remove}>{remove ? '移出' : '转入'}</span>
                                        </li>
                                    );
                                })}
                            </ul>
                            <p>{live ? '保存后名单立即生效。' : '名单保存后，需发布路线才能让成员访问。'}</p>
                        </>
                    )}
                </AdminModal>
            )}
        </section>
    );
}
