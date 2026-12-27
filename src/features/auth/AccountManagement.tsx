// 成员名单与开户共用入口，管理员目录继续独立渲染。
import { PlusOutlined } from '@ant-design/icons';
import { Alert, Button, Card, Checkbox } from 'antd';
import { AdminSearchInput } from '../../shared/AdminSearchInput';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DirectoryHeading } from '../organizations/DirectorySummary';
import { useResource } from '../organizations/data';
import { MemberImport } from './MemberImport';
import { AdminDirectory } from './AdminDirectory';
import { MemberDetailDialog } from './MemberDetailDialog';
import { useAdminSession } from './session';
import { ColumnFilter, TrainingBatch } from './RosterControls';
import {
    association,
    training,
    participation,
    roles,
    labels,
    belongs,
    campStatus,
    values,
    loadRoster,
    matchingYears,
    type MemberScope,
    type RosterMember,
    type Criteria,
} from './memberRoster';
import './member-directory.css';

export type AccountKind = 'members' | 'admin-accounts';
const pageSize = 20;

// 按路由展示成员目录或后台管理员目录。
export function AccountManagement({ kind }: { kind: AccountKind }) {
    return kind === 'admin-accounts' ? <AdminDirectory /> : <MemberDirectory />;
}

function MemberDirectory() {
    const { identity } = useAdminSession();
    const business = identity.write_capabilities?.business_admin === true;
    const mayWrite = business && identity.write_capabilities?.member_write === true;
    const params = new URLSearchParams(window.location.search);
    const [scope, setScope] = useState<MemberScope>(params.get('scope') === 'camp' ? 'camp' : 'association');
    const camp = scope === 'camp';
    const [selected, setSelected] = useState(params.get('member_id'));
    const [filters, setFilters] = useState<Criteria>(() =>
        Object.fromEntries(
            Object.keys(labels)
                .filter((key) => params.has(key))
                .map((key) => [key, params.getAll(key)]),
        ),
    );
    const [text, setText] = useState(params.get('q') ?? '');
    const [search, setSearch] = useState(text);
    const [page, setPage] = useState(1);
    const [checked, setChecked] = useState<string[]>([]);
    const [batch, setBatch] = useState<RosterMember[]>();
    const [version, setVersion] = useState(0);
    const [members, setMembers] = useState<RosterMember[]>();
    const [error, setError] = useState('');
    const [importing, setImporting] = useState(false);
    const top = useRef<HTMLDivElement>(null);
    const { data: summary, error: metricError } = useResource<{ members: number | null; schools: number | null }>(
        'overview',
        version,
    );
    useEffect(() => {
        const controller = new AbortController();

        loadRoster(controller.signal)
            .then((rows) => {
                if (!controller.signal.aborted) setMembers(rows);
            })
            .catch((reason) => {
                if (!controller.signal.aborted) setError(String(reason));
            });
        return () => controller.abort();
    }, [version]);
    const all = useMemo(() => members?.filter((row) => belongs(row, scope)) ?? [], [members, scope]);
    const columns = Object.keys(labels).filter((key) =>
        camp ? !['training_status', 'association_status'].includes(key) : key !== 'participation_status',
    );
    const options = useMemo(() => {
        const catalog: Record<string, Record<string, string>> = {
            association_status: association,
            training_status: training,
            participation_status: participation,
            identity: Object.fromEntries(
                Object.entries(roles).filter(([key]) =>
                    camp ? ['student', 'ta', 'camp_leader'].includes(key) : key !== 'camp_leader',
                ),
            ),
        };
        for (const key of ['school', 'major', 'grade', 'department']) {
            const list = [...new Set(all.flatMap((row) => values(row, key, camp)))].sort((a, b) =>
                a.localeCompare(b, 'zh-CN', { numeric: true }),
            );
            catalog[key] = Object.fromEntries(
                list.map((item) => [item, key === 'department' && camp ? item + ' 年训练营' : item]),
            );
        }
        return catalog;
    }, [all, camp]);
    const filtered = useMemo(
        () =>
            all.filter((row) => {
                if (search && ![row.name, row.username].some((v) => v?.toLowerCase().includes(search.toLowerCase())))
                    return false;
                if (
                    camp &&
                    (filters.department?.length || filters.participation_status?.length) &&
                    !matchingYears(row, filters).length
                )
                    return false;
                return Object.entries(filters).every(
                    ([key, items]) =>
                        !items.length ||
                        key === 'participation_status' ||
                        values(row, key, camp).some((v) => items.includes(v)),
                );
            }),
        [all, search, filters, camp],
    );
    const selectedMember = all.find((row) => row.account_id === selected);
    const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
    const current = Math.min(page, pageCount);
    const offset = (current - 1) * pageSize;
    const visible = filtered.slice(offset, offset + pageSize);
    const chosen = visible.filter((row) => checked.includes(row.account_id));
    function refresh() {
        setError('');
        setMembers(undefined);
        setVersion((v) => v + 1);
        setChecked([]);
    }
    function reset() {
        setPage(1);
        setChecked([]);
    }
    function clear() {
        setSearch('');
        setText('');
        setFilters({});
        reset();
    }
    function applySearch(value: string) {
        setSearch(value.trim());
        setText(value);
        reset();
    }
    function apply(key: string, items: string[]) {
        setFilters({ ...filters, [key]: items });
        reset();
    }
    function count(group: MemberScope) {
        return members?.filter((row) => belongs(row, group)).length ?? '—';
    }
    function cell(row: RosterMember, key: string) {
        const items = values(row, key, camp);
        if (key === 'identity')
            return items.length ? (
                <div className="member-role-tags">
                    {items.map((role) => (
                        <span className="member-pill" key={role}>
                            {roles[role] ?? role}
                        </span>
                    ))}
                </div>
            ) : (
                '暂无记录'
            );
        if (key.endsWith('_status')) {
            const value =
                key === 'participation_status'
                    ? campStatus(row, matchingYears(row, filters)[0])
                    : options[key][items[0]];
            const tone =
                key === 'association_status'
                    ? items[0] === 'in_association'
                        ? 'here'
                        : 'neutral'
                    : ['正在培训', '在训中'].includes(value)
                      ? 'active'
                      : 'neutral';
            return (
                <span className="member-pill" data-tone={tone} title={value === '—' ? '年度参训状态待接入' : undefined}>
                    {value || '暂无记录'}
                </span>
            );
        }
        if (key === 'major' && !('major' in row)) return <span title="名单摘要暂未提供专业，请查看详情">—</span>;
        return items.map((v) => options[key][v] ?? v).join('、') || '暂无记录';
    }
    if (importing) return <MemberImport initialScope={scope} close={() => setImporting(false)} refresh={refresh} />;
    return (
        <div className="people-directory people-members">
            <DirectoryHeading code="MEMBER DIRECTORY" title="成员管理">
                <div className="member-tools">
                    <div className="member-switcher" role="group" aria-label="成员分类">
                        {(['association', 'camp'] as const).map((key) => (
                            <button
                                key={key}
                                aria-pressed={scope === key}
                                onClick={() => {
                                    if (scope !== key) {
                                        setScope(key);
                                        clear();
                                    }
                                }}
                            >
                                {key === 'camp' ? '卓工训练营' : '深大协会'}
                            </button>
                        ))}
                    </div>
                    {business && (
                        <Button
                            type="primary"
                            aria-label="生成账号"
                            icon={<PlusOutlined aria-hidden="true" />}
                            onClick={() => setImporting(true)}
                        >
                            生成账号
                        </Button>
                    )}
                </div>
            </DirectoryHeading>
            <div className="people-metrics">
                <section className="member-sum">
                    <div>
                        <span>总成员数</span>
                        <strong>{summary?.members ?? members?.length ?? '—'}</strong>
                        <small>人</small>
                    </div>
                    <div className="member-breakdown">
                        <span>
                            深大协会 <b>{count('association')}</b> 人
                        </span>
                        <span>
                            卓工训练营 <b>{count('camp')}</b> 人
                        </span>
                    </div>
                </section>
                <section>
                    <span>合作院校</span>
                    <strong>{summary?.schools ?? '—'}</strong>
                    <small>所</small>
                </section>
            </div>
            {(error || metricError) && (
                <Alert type="error" title={error || metricError} action={<Button onClick={refresh}>重试</Button>} />
            )}
            <div ref={top} className="member-anchor">
                <Card className="member-list-card">
                    <div className="member-list-toolbar">
                        <div className="member-list-search">
                            <AdminSearchInput
                                aria-label="搜索姓名、账号"
                                placeholder="搜索姓名、账号"
                                value={text}
                                onQuery={(value) => {
                                    setText(value);
                                    if (!value) applySearch('');
                                }}
                                onSearch={applySearch}
                                searchLabel="搜索成员"
                            />
                        </div>
                        <div className="member-list-controls">
                            {!!chosen.length && (
                                <>
                                    <span className="member-list-count">
                                        已选 <strong>{chosen.length}</strong> 人
                                    </span>
                                    <Button type="primary" onClick={() => setBatch(chosen)}>
                                        批量调整{camp ? '参训' : '培训'}状态
                                    </Button>
                                </>
                            )}
                            <span className="member-list-count" role="status">
                                筛选结果 <strong>{members ? filtered.length : '—'}</strong> 人
                            </span>
                            <Button onClick={clear}>清空筛选</Button>
                        </div>
                    </div>
                    {(search || Object.values(filters).some((items) => items.length)) && (
                        <div className="member-active-filters" role="group" aria-label="当前筛选条件">
                            {search && <button onClick={() => applySearch('')}>搜索：{search} ×</button>}
                            {Object.entries(filters).map(([key, items]) =>
                                items.map((item) => (
                                    <button
                                        key={key + item}
                                        aria-label={'移除' + labels[key] + '：' + (options[key]?.[item] ?? item)}
                                        onClick={() =>
                                            apply(
                                                key,
                                                items.filter((v) => v !== item),
                                            )
                                        }
                                    >
                                        {labels[key]}：{options[key]?.[item] ?? item} ×
                                    </button>
                                )),
                            )}
                        </div>
                    )}
                    <div className="member-grid">
                        <table aria-label="成员名单">
                            <colgroup>
                                {(camp
                                    ? [4, 5, 12, 12, 13, 9, 10, 12, 12, 11]
                                    : [3.5, 5, 11, 11, 12, 8.5, 9, 11, 10, 10, 9]
                                ).map((width, i) => (
                                    <col key={i} style={{ width: width + '%' }} />
                                ))}
                            </colgroup>
                            <thead>
                                <tr>
                                    <th>
                                        {mayWrite && (
                                            <Checkbox
                                                aria-label="全选本页"
                                                disabled={!visible.length}
                                                indeterminate={chosen.length > 0 && chosen.length < visible.length}
                                                checked={!!visible.length && chosen.length === visible.length}
                                                onChange={(e) =>
                                                    setChecked(e.target.checked ? visible.map((r) => r.account_id) : [])
                                                }
                                            />
                                        )}
                                    </th>
                                    <th>序号</th>
                                    <th>
                                        <span className="roster-name">姓名／账号</span>
                                    </th>
                                    {columns.map((key) => (
                                        <th key={key}>
                                            <ColumnFilter
                                                label={labels[key]}
                                                options={options[key]}
                                                selected={filters[key] ?? []}
                                                apply={(items) => apply(key, items)}
                                                missing={
                                                    (key === 'major' &&
                                                        all.length > 0 &&
                                                        !all.some((row) => 'major' in row)) ||
                                                    (key === 'participation_status' &&
                                                        !all.some((row) => row.camp_participations))
                                                }
                                            />
                                        </th>
                                    ))}
                                    <th>操作</th>
                                </tr>
                            </thead>
                            <tbody>
                                {visible.map((row, i) => (
                                    <tr key={row.account_id}>
                                        <td>
                                            {mayWrite && (
                                                <Checkbox
                                                    aria-label={'选择' + row.name}
                                                    checked={checked.includes(row.account_id)}
                                                    onChange={(e) =>
                                                        setChecked(
                                                            e.target.checked
                                                                ? [...checked, row.account_id]
                                                                : checked.filter((id) => id !== row.account_id),
                                                        )
                                                    }
                                                />
                                            )}
                                        </td>
                                        <td>{offset + i + 1}</td>
                                        <td>
                                            <div className="roster-name">
                                                {row.name}
                                                <small>{row.username}</small>
                                            </div>
                                        </td>
                                        {columns.map((key) => (
                                            <td key={key}>{cell(row, key)}</td>
                                        ))}
                                        <td>
                                            <Button type="link" onClick={() => setSelected(row.account_id)}>
                                                查看详情
                                            </Button>
                                        </td>
                                    </tr>
                                ))}
                                {!visible.length && (
                                    <tr>
                                        <td colSpan={columns.length + 4}>
                                            {error ? '名单暂不可用' : members ? '暂无成员' : '正在读取名单…'}
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                    <div className="member-pagination">
                        <nav aria-label="成员分页">
                            {Array.from({ length: pageCount + 2 }, (_, i) => {
                                const prev = i === 0,
                                    next = i === pageCount + 1;
                                const target = prev ? current - 1 : next ? current + 1 : i;
                                return (
                                    <button
                                        key={i}
                                        disabled={target < 1 || target > pageCount}
                                        aria-label={prev ? '上一页' : next ? '下一页' : '第' + i + '页'}
                                        aria-current={i === current ? 'page' : undefined}
                                        onClick={() => {
                                            if (target === current) return;
                                            setPage(target);
                                            setChecked([]);
                                            top.current?.scrollIntoView({ block: 'start' });
                                        }}
                                    >
                                        {prev ? '‹' : next ? '›' : i}
                                    </button>
                                );
                            })}
                        </nav>
                    </div>
                </Card>
            </div>
            {selected && (
                <MemberDetailDialog
                    accountId={selected}
                    scope={scope}
                    preferredYear={camp && selectedMember ? matchingYears(selectedMember, filters)[0] : undefined}
                    onChanged={refresh}
                    onClose={() => setSelected(null)}
                />
            )}
            {batch && <TrainingBatch rows={batch} camp={camp} refresh={refresh} close={() => setBatch(undefined)} />}
        </div>
    );
}
