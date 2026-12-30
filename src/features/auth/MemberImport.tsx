// 统一编辑成员名单，预览通过后才允许使用同一幂等键确认开户。
import { Button, Checkbox } from 'antd';
import { AdminModal } from '../../shared/AdminModal';
import { usePageLeave } from '../../shared/usePageLeave';
import { useEffect, useRef, useState } from 'react';
import {
    ArrowLeftOutlined,
    DeleteOutlined,
    DownloadOutlined,
    UploadOutlined,
    FileExcelOutlined,
    PlusOutlined,
    InfoCircleOutlined,
} from '@ant-design/icons';
import { requestAccount } from './accountRequests';
import { useAdminSession } from './session';
import { MEMBER_HEADERS, readMemberWorkbook, exportMembers } from './memberWorkbook';
import type { MemberScope } from './memberRoster';
import { RosterSelect } from './RosterControls';
import './member-import.css';

const ISSUE_LABELS: Readonly<Partial<Record<string, string>>> = {
    duplicate_username: '账号在名单内重复',
    existing_username: '账号已存在',
    duplicate_student_number: '账号在名单内重复',
    existing_student_number: '账号已存在',
    invalid_field: '内容为空或格式无效',
};
type RowIssue = { field: string; code: string; message?: string };
type Preview = {
    preview_id: string;
    can_confirm: boolean;
    valid: boolean;
    items: {
        row_number: number;
        username: string | null;
        issues: RowIssue[];
    }[];
};
type Receipt = { items: { row_number: number; username: string; initial_password?: string | null }[] };
type CampYears = { years: number[] };

function describeIssue(issue: RowIssue) {
    return issue['message'] || ISSUE_LABELS[issue['code']] || '记录校验失败，请核对输入';
}

const fields = ['name', 'student_number', 'school', 'grade', 'major'];
type Row = { id: number; cells: string[] };
type Problem = Record<string, string>;
type Ask = { fromFile?: boolean; title: string; message: string; actions: [string, () => void][] };
type Props = { initialScope: MemberScope; close: () => void; refresh: () => void };
function filled(row: Row) {
    return row.cells.some((v) => v.trim());
}
function blank(id: number, cells = fields.map(() => '')): Row {
    return { id, cells };
}

function validate(rows: Row[]) {
    const errors: Problem = {};
    const seen = new Map<string, Row>();
    const line = (row: Row) => rows.indexOf(row) + 1;
    for (const row of rows) {
        if (!filled(row)) continue;
        row.cells.forEach((raw, index) => {
            const text = raw.trim();
            if (!text) errors[row.id + '-' + index] = '请填写' + MEMBER_HEADERS[index];
            else if (text.length > 128 || /\p{Cc}/u.test(text))
                errors[row.id + '-' + index] = '格式不正确或超过 128 字符';
        });
        const number = row.cells[1].trim();
        if (!number) continue;
        if (/\s/.test(number)) errors[row.id + '-1'] = '账号不能含空格';
        const other = seen.get(number);
        if (other !== undefined) {
            errors[row.id + '-1'] = '与第 ' + line(other) + ' 行重复';
            errors[other.id + '-1'] ??= '与第 ' + line(row) + ' 行重复';
            continue;
        }
        seen.set(number, row);
    }
    return errors;
}

// 名单来源与返回分类分开保存，切换页宽不重建表格。
export function MemberImport({ initialScope, close, refresh }: Props) {
    const { identity } = useAdminSession();
    const allowed = identity.write_capabilities?.member_account_import === true;
    const [scope, setScope] = useState(initialScope);
    const camp = scope === 'camp';
    const [year, setYear] = useState('');
    const [years, setYears] = useState<Record<string, string>>({});
    const [yearError, setYearError] = useState('');
    const [retry, setRetry] = useState(0);
    const serial = useRef(5);
    const [rows, setRows] = useState<Row[]>(() => Array.from({ length: 5 }, (_, i) => blank(i)));
    const [picked, setPicked] = useState<number[]>([]);
    const [toast, setToast] = useState('');
    useEffect(() => {
        if (!toast) return;
        const timer = setTimeout(() => setToast(''), 2400);
        return () => clearTimeout(timer);
    }, [toast]);
    const [notice, setNotice] = useState('');
    const [issues, setIssues] = useState<Problem>({});
    const [review, setReview] = useState<{ preview: Preview; key: string }>();
    const [receipt, setReceipt] = useState<Receipt>();
    const [busy, setBusy] = useState(false);
    const [unknown, setUnknown] = useState(false);
    const [ask, setAsk] = useState<Ask>();

    const file = useRef<HTMLInputElement>(null);
    const importButton = useRef<HTMLButtonElement>(null);
    const lock = useRef(false);
    const active = rows.filter(filled);
    const frozen = !!review || !!receipt;
    const display = frozen ? active : rows;
    const request = useRef<AbortController | null>(null);
    useEffect(() => () => request.current?.abort(), []);
    useEffect(() => {
        if (!camp) return;
        const controller = new AbortController();
        requestAccount<CampYears>('seating/camps', 'GET', undefined, controller.signal)
            .then((data) => {
                if (controller.signal.aborted) return;
                setYear((prev) => (data.years.includes(Number(prev)) ? prev : ''));
                setYears(Object.fromEntries(data.years.map((y) => [String(y), y + ' 年'])));
                if (!data.years.length) setYearError('没有可用的训练营年份');
            })
            .catch((e) => {
                if (!controller.signal.aborted) setYearError(String(e));
            });
        return () => controller.abort();
    }, [camp, retry]);
    usePageLeave(!receipt && active.length > 0, busy);
    // 保留其他行和未修改字段的服务端错误，行序改变后按稳定标识重新核对重复账号。
    function retainIssues(next: Row[], changed?: string) {
        if (!Object.keys(issues).length) return;
        const current = validate(next);
        const remaining: Problem = {};
        for (const row of next) {
            if (!filled(row)) continue;
            fields.forEach((_, index) => {
                const key = row.id + '-' + index;
                if (key === changed || issues[key]?.endsWith('行重复')) {
                    if (current[key]) remaining[key] = current[key];
                } else if (issues[key]) remaining[key] = issues[key];
            });
        }
        setIssues(remaining);
        setNotice(Object.keys(remaining).length ? '请修改标红内容' : '');
    }
    function clear() {
        setReview(undefined);
        setIssues({});
        setNotice('');
        setPicked([]);
    }
    function back() {
        if (!receipt && active.length)
            setAsk({
                title: '返回成员管理',
                message: unknown ? '开户结果尚未确认，离开后请先核实名单，避免重复提交。' : '返回后将丢失当前名单。',
                actions: [['放弃修改', close]],
            });
        else close();
    }
    function focus(key: string) {
        requestAnimationFrame(() => {
            const field = document.getElementById('entry-' + key);
            field?.focus({ preventScroll: true });
            field?.scrollIntoView({ block: 'center', inline: 'nearest' });
        });
    }
    function remove(ids: number[]) {
        const drop = () => {
            const next = rows.filter((row) => !ids.includes(row.id));
            setRows(next.length ? next : [blank(serial.current++)]);
            setPicked([]);
            retainIssues(next);
        };
        if (ids.length > 1 || active.some((row) => ids.includes(row.id)))
            setAsk({
                title: '删除名单行',
                message: '确定从本次名单移除 ' + ids.length + ' 行吗？不会删除系统中的成员。',
                actions: [['确认删除', drop]],
            });
        else drop();
    }
    function applyIssues(errors: Problem) {
        setIssues(errors);
        const first =
            rows.flatMap(({ id }) => fields.map((_, column) => id + '-' + column)).find((key) => !!errors[key]) ??
            Object.keys(errors)[0];
        if (first) {
            const count = new Set(Object.keys(errors).map((key) => key.split('-')[0])).size;
            setNotice(count + ' 行有误，请修改标红内容');
            focus(first);
        }
        return !!first;
    }
    async function upload(input: File) {
        if (lock.current) return;
        lock.current = true;
        setBusy(true);
        try {
            const incoming = (await readMemberWorkbook(input)).map((cells) => blank(serial.current++, cells));
            function applyRows(next: Row[]) {
                if (next.length > 100) {
                    setNotice('追加后超过 100 人，请分批导入');
                    return;
                }
                const errors = validate(next);
                const duplicate = Object.entries(errors).find(([, msg]) => msg.endsWith('行重复'));
                if (duplicate) {
                    const line = next.findIndex((row) => row.id + '-1' === duplicate[0]) + 1;
                    setNotice('名单第 ' + line + ' 行账号' + duplicate[1] + '，请核对后重试');
                    return;
                }
                clear();
                setRows(next);
                if (!applyIssues(errors)) setToast('已导入 ' + incoming.length + ' 人');
            }
            if (active.length)
                setAsk({
                    title: '导入成员名单',
                    fromFile: true,
                    message:
                        '当前已有 ' + active.length + ' 人，新文件包含 ' + incoming.length + ' 人。请选择导入方式。',
                    actions: [
                        ['覆盖', () => applyRows(incoming)],
                        ['追加', () => applyRows([...active, ...incoming])],
                    ],
                });
            else applyRows(incoming);
        } catch (e) {
            setNotice(String(e));
        } finally {
            lock.current = false;
            setBusy(false);
        }
    }
    async function submit() {
        if (lock.current || receipt) return;
        if (camp && !years[year]) {
            setNotice('请先选择所属训练营年份');
            document.querySelector<HTMLButtonElement>('.year-picker button')?.focus();
            return;
        }
        if (!active.length) {
            setNotice('请至少填写一名成员');
            focus(rows[0].id + '-0');
            return;
        }
        if (applyIssues(validate(rows))) return;
        if (review && (!allowed || !review.preview.can_confirm)) return;
        lock.current = true;
        setBusy(true);
        setNotice('');
        const controller = new AbortController();
        request.current = controller;
        try {
            if (review) {
                const result = await requestAccount<Receipt>(
                    'member-account-imports/confirm',
                    'POST',
                    { preview_id: review.preview.preview_id, idempotency_key: review.key },
                    controller.signal,
                );
                if (controller.signal.aborted) return;
                setReceipt(result);
                setUnknown(false);
                refresh();
            } else {
                const preview = await requestAccount<Preview>(
                    'member-account-imports/preview',
                    'POST',
                    {
                        rows: active.map((row) =>
                            Object.fromEntries(fields.map((key, i) => [key, row.cells[i].trim()])),
                        ),
                        affiliation: scope,
                        ...(camp ? { camp_year: Number(year) } : {}),
                    },
                    controller.signal,
                );
                if (controller.signal.aborted) return;
                const errors: Problem = {};
                for (const item of preview.items) {
                    const row = active[item.row_number - 1];
                    if (!row) throw Error('预览行号与名单不一致，请重新校验');
                    for (const issue of item.issues) {
                        const col = issue.field === 'username' ? 1 : Math.max(0, fields.indexOf(issue.field));
                        errors[row.id + '-' + col] = describeIssue(issue);
                    }
                }
                if (applyIssues(errors)) return;
                if (
                    !preview.valid ||
                    preview.items.length !== active.length ||
                    new Set(preview.items.map((i) => i.row_number)).size !== active.length
                )
                    throw Error('名单未全部通过，请核对后重试');
                setRows(active.map((row) => ({ ...row, cells: row.cells.map((value) => value.trim()) })));
                document.getElementById('enroll-grid')?.scrollTo(0, 0);
                setReview({ preview, key: crypto.randomUUID() });
                setPicked([]);
                if (!preview.can_confirm || !allowed) setNotice('校验通过，当前未开放确认开户权限或写入能力');
            }
        } catch (e) {
            if (controller.signal.aborted) return;
            const message = e instanceof Error ? e.message : String(e);
            if (review && /预览已过期|预览不存在|名单存在新冲突/.test(message)) {
                setUnknown(false);
                setReview(undefined);
                setNotice(message + '，请重新预览');
            } else if (review && !unknown && /^(会话已过期|当前身份没有操作权限|请检查填写内容)/.test(message)) {
                setReview(undefined);
                setNotice(message);
            } else if (review) {
                setUnknown(true);
                setNotice(message + '。请使用同一请求重试核对开户结果。');
            } else setNotice(message);
        } finally {
            lock.current = false;
            setBusy(false);
        }
    }
    const who = camp ? year + ' 年卓工训练营成员' : '深大协会成员';
    const summary = receipt
        ? who + ' · 已生成 ' + receipt.items.length + ' 个账号'
        : review
          ? who + ' · 共 ' + active.length + ' 人，校验通过，请核对名单'
          : active.length
            ? '已填写 ' + active.length + ' 人' + (picked.length ? ' · 已选 ' + picked.length + ' 行' : '')
            : '点击单元格填写，或导入 Excel 名单（.xlsx）';
    const backButton = (
        <button data-act="back" disabled={busy} onClick={back}>
            <ArrowLeftOutlined aria-hidden="true" />
            返回成员管理
        </button>
    );
    return (
        <section id="member-enrollment" aria-busy={busy}>
            <header className="member-import-header">
                <div>
                    <p>CREATE ACCOUNTS</p>
                    <h1>生成账号</h1>
                </div>
                {backButton}
            </header>
            <div className="group">
                {camp && (
                    <>
                        {yearError && (
                            <button
                                onClick={() => {
                                    setYearError('');
                                    setRetry((x) => x + 1);
                                }}
                            >
                                {yearError} · 重试
                            </button>
                        )}
                        <div className="year-picker">
                            <RosterSelect
                                options={years}
                                value={year}
                                label="所属训练营年份"
                                invalid={notice === '请先选择所属训练营年份'}
                                disabled={busy || frozen}
                                change={(value) => {
                                    setYear(value);
                                    clear();
                                }}
                                placeholder="请选择训练营年份"
                            />
                        </div>
                    </>
                )}
                <div className="seg">
                    {(['association', 'camp'] as const).map((key) => (
                        <button
                            key={key}
                            disabled={busy || !!receipt || unknown}
                            aria-pressed={scope === key}
                            onClick={() => {
                                if (scope !== key) {
                                    clear();
                                    setYearError('');
                                    if (key === 'camp') {
                                        setYears({});
                                    }
                                    setScope(key);
                                }
                            }}
                        >
                            {key === 'association' ? '深大协会成员' : '卓工训练营成员'}
                        </button>
                    ))}
                </div>
            </div>
            <div className="sheet">
                <div className="bar">
                    <h2>
                        成员名单 <span id="enroll-total">{active.length} 人</span>
                    </h2>
                    <div className="actions" id="enroll-tools">
                        {!frozen && (
                            <>
                                <button
                                    data-act="add"
                                    disabled={busy}
                                    onClick={() => {
                                        if (rows.length >= 100) {
                                            setToast('每批最多 100 行，请分批处理');
                                            return;
                                        }
                                        const id = serial.current++;
                                        setRows([...rows, blank(id)]);
                                        focus(id + '-0');
                                    }}
                                >
                                    <PlusOutlined aria-hidden="true" />
                                    添加行
                                </button>
                                <button
                                    data-act="drop"
                                    className="delete-action"
                                    disabled={!picked.length || busy}
                                    onClick={() => remove(picked)}
                                >
                                    <DeleteOutlined aria-hidden="true" />
                                    删除行
                                </button>
                            </>
                        )}
                        <button
                            data-act="export"
                            disabled={busy}
                            onClick={() =>
                                active.length
                                    ? exportMembers(active.map((row) => row.cells))
                                    : setNotice('请先填写成员名单')
                            }
                        >
                            <DownloadOutlined aria-hidden="true" />
                            导出
                        </button>
                        {!frozen && (
                            <>
                                <button
                                    ref={importButton}
                                    data-act="import"
                                    disabled={busy}
                                    onClick={() => file.current?.click()}
                                >
                                    <UploadOutlined aria-hidden="true" />
                                    导入
                                </button>
                                <button data-act="template" disabled={busy} onClick={() => exportMembers([])}>
                                    <FileExcelOutlined aria-hidden="true" />
                                    获取模板
                                </button>
                                <input
                                    ref={file}
                                    hidden
                                    type="file"
                                    accept=".xlsx"
                                    onChange={(e) => {
                                        const input = e.target.files?.[0];
                                        e.target.value = '';
                                        if (input) void upload(input);
                                    }}
                                />
                            </>
                        )}
                    </div>
                </div>
                <div id="enroll-grid">
                    <table aria-label="成员名单">
                        <colgroup>
                            {['46px', '58px', '15%', '19%', '21%', '13%', 'auto', '94px'].map((width) => (
                                <col key={width} style={{ width }} />
                            ))}
                        </colgroup>
                        <thead>
                            <tr>
                                <th>
                                    {!frozen && (
                                        <Checkbox
                                            aria-label="全选"
                                            checked={picked.length === rows.length}
                                            indeterminate={!!picked.length && picked.length < rows.length}
                                            disabled={busy}
                                            onChange={(e) =>
                                                setPicked(e.target.checked ? rows.map((row) => row.id) : [])
                                            }
                                        />
                                    )}
                                </th>
                                {['序号', ...MEMBER_HEADERS, '操作'].map((label) => (
                                    <th key={label}>{label}</th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {display.map(({ id, cells }, i) => (
                                <tr key={id} className={picked.includes(id) ? 'chosen' : ''}>
                                    <td>
                                        {!frozen && (
                                            <Checkbox
                                                aria-label={'选择第' + (i + 1) + '行'}
                                                disabled={busy}
                                                tabIndex={-1}
                                                checked={picked.includes(id)}
                                                onChange={(e) =>
                                                    setPicked(
                                                        e.target.checked
                                                            ? [...picked, id]
                                                            : picked.filter((v) => v !== id),
                                                    )
                                                }
                                            />
                                        )}
                                    </td>
                                    <td>{i + 1}</td>
                                    {cells.map((cell, j) => {
                                        const key = id + '-' + j;
                                        return (
                                            <td key={j}>
                                                <input
                                                    type="text"
                                                    autoComplete="off"
                                                    id={'entry-' + key}
                                                    value={cell}
                                                    readOnly={busy || frozen}
                                                    aria-invalid={!!issues[key]}
                                                    aria-describedby={issues[key] ? 'issue-' + key : undefined}
                                                    aria-label={'第' + (i + 1) + '行' + MEMBER_HEADERS[j]}
                                                    onChange={(e) => {
                                                        const value = e.target.value;
                                                        const next = rows.map((row) =>
                                                            row.id === id
                                                                ? {
                                                                      id,
                                                                      cells: cells.map((v, k) => (k === j ? value : v)),
                                                                  }
                                                                : row,
                                                        );
                                                        setRows(next);
                                                        retainIssues(next, key);
                                                        if (!Object.keys(issues).length) setNotice('');
                                                    }}
                                                />
                                                {issues[key] && <small id={'issue-' + key}>{issues[key]}</small>}
                                            </td>
                                        );
                                    })}
                                    <td>
                                        {frozen ? (
                                            <span style={{ color: '#21755e' }}>{receipt ? '已生成' : '已通过'}</span>
                                        ) : (
                                            <button
                                                className="delete-action"
                                                tabIndex={-1}
                                                aria-label={'删除第' + (i + 1) + '行'}
                                                disabled={busy}
                                                onClick={() => remove([id])}
                                            >
                                                删除
                                            </button>
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                {receipt && (
                    <section className="receipt">
                        <h3>开户回执</h3>
                        <p>初始密码仅首次显示，请妥善发放。未取得密码时请通过重置密码处理。</p>
                        {receipt.items.map((item) => (
                            <p key={item.row_number}>
                                {item.username}　{item.initial_password ?? '不再显示初始密码'}
                            </p>
                        ))}
                    </section>
                )}
                <footer>
                    <div id="enroll-status" className={notice ? 'bad' : frozen ? 'good' : ''} role="status">
                        {busy ? '正在处理…' : notice || summary}
                    </div>
                    <div className="actions" id="enroll-bottom">
                        {receipt ? (
                            <>
                                <button
                                    data-act="reset"
                                    onClick={() => {
                                        clear();
                                        setReceipt(undefined);

                                        setRows(Array.from({ length: 5 }, () => blank(serial.current++)));
                                    }}
                                >
                                    继续添加
                                </button>
                                {backButton}
                            </>
                        ) : review ? (
                            <>
                                <button data-act="edit" disabled={busy || unknown} onClick={clear}>
                                    继续修改
                                </button>
                                <button
                                    data-act="confirm"
                                    disabled={busy || !allowed || !review.preview.can_confirm}
                                    onClick={submit}
                                >
                                    {unknown ? '重试核对结果' : '确定生成'}
                                </button>
                            </>
                        ) : (
                            <button data-act="check" disabled={busy} onClick={submit}>
                                完成
                            </button>
                        )}
                    </div>
                </footer>
            </div>
            <div className="hint">
                <InfoCircleOutlined />
                账号用于登录，请按文本格式填写。每批最多 100 人。
            </div>
            {toast && (
                <div id="enroll-notice" role="status">
                    {toast}
                </div>
            )}
            {ask && (
                <AdminModal
                    open
                    title={ask.title}
                    returnFocus={ask.fromFile ? importButton : undefined}
                    width={420}
                    mask={{ closable: false }}
                    onCancel={() => setAsk(undefined)}
                    footer={
                        <>
                            <Button autoFocus autoInsertSpace={false} onClick={() => setAsk(undefined)}>
                                取消
                            </Button>
                            {ask.actions.map(([label, run]) => {
                                const danger = label !== '追加';
                                return (
                                    <Button
                                        key={label}
                                        autoInsertSpace={false}
                                        danger={danger}
                                        className={danger ? 'destructive' : undefined}
                                        type={danger ? 'default' : 'primary'}
                                        onClick={() => {
                                            setAsk(undefined);
                                            run();
                                        }}
                                    >
                                        {label}
                                    </Button>
                                );
                            })}
                        </>
                    }
                >
                    {ask.message}
                </AdminModal>
            )}
        </section>
    );
}
