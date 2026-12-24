// 成员列筛选的暂选层、共享单选框与批量调整回执。
import { useEffect, useLayoutEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, Checkbox, Modal, Alert } from 'antd';
import { DownOutlined, FilterOutlined, SearchOutlined } from '@ant-design/icons';
import { changeTraining, participation, training, type RosterMember } from './memberRoster';

type Choices = Record<string, string>;

// 单选框在提交前仅移动高亮项，关闭后保持原值。
export function RosterSelect({
    options,
    value,
    change,
    label,
    disabled,
    placeholder,
    invalid,
}: {
    options: Choices;
    value: string;
    change: (v: string) => void;
    label: string;
    disabled?: boolean;
    placeholder?: string;
    invalid?: boolean;
}) {
    const id = useId();
    const trigger = useRef<HTMLButtonElement>(null);
    const [index, setIndex] = useState(-1);
    const keys = Object.keys(options).sort((a, b) => Number(b) - Number(a));
    const open = index >= 0;
    const start = () => setIndex(Math.max(0, keys.indexOf(value)));
    function choose(key: string) {
        change(key);
        setIndex(-1);
    }
    useEffect(() => {
        if (open) document.getElementById(id + index)?.scrollIntoView({ block: 'nearest' });
    }, [id, index, open]);
    useLayoutEffect(() => {
        const control = trigger.current;
        const menu = document.getElementById(id);
        if (!open || !control || !menu) return;
        function position() {
            if (!control || !menu) return;
            const box = control.getBoundingClientRect();
            const below = innerHeight - box.bottom - 14;
            const above = box.top - 14;
            const flip = below < menu.scrollHeight && above > below;
            menu.style.maxHeight = Math.min(210, Math.max(44, flip ? above : below)) + 'px';
            menu.style.top = flip ? 'auto' : 'calc(100% + 6px)';
            menu.style.bottom = flip ? 'calc(100% + 6px)' : 'auto';
        }
        position();
        window.addEventListener('resize', position);
        window.addEventListener('scroll', position, true);
        return () => {
            window.removeEventListener('resize', position);
            window.removeEventListener('scroll', position, true);
        };
    }, [id, open]);
    return (
        <div
            className="roster-choice"
            onKeyUp={(e) => {
                if (e.key === 'Escape') e.stopPropagation();
            }}
            onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) setIndex(-1);
            }}
        >
            <button
                type="button"
                ref={trigger}
                role="combobox"
                aria-invalid={invalid}
                value={value}
                aria-label={label}
                disabled={disabled || !keys.length}
                aria-expanded={open}
                aria-controls={id}
                aria-activedescendant={open ? id + index : undefined}
                onClick={() => (open ? setIndex(-1) : start())}
                onKeyDown={(e) => {
                    if (e.key === 'Tab') {
                        setIndex(-1);
                        return;
                    }
                    if (
                        !['ArrowUp', 'ArrowDown', 'Home', 'End', 'Escape', 'Enter', ' '].includes(e.key) ||
                        (!open && e.key === 'Escape')
                    )
                        return;
                    e.preventDefault();
                    e.stopPropagation();
                    if (e.key === 'Escape') setIndex(-1);
                    else if (e.key === 'Home') setIndex(0);
                    else if (e.key === 'End') setIndex(keys.length - 1);
                    else if (!open) start();
                    else if (e.key === 'Enter' || e.key === ' ') choose(keys[index]);
                    else setIndex((index + (e.key === 'ArrowDown' ? 1 : -1) + keys.length) % keys.length);
                }}
            >
                <span>{options[value] ?? placeholder}</span>
                <DownOutlined />
            </button>
            {open && (
                <div id={id} role="listbox">
                    {keys.map((key, i) => (
                        <div
                            role="option"
                            key={key}
                            id={id + i}
                            aria-selected={value === key}
                            data-active={i === index}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => choose(key)}
                        >
                            {options[key]}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

// 每次打开复用已提交的选择，关闭时丢弃未确认的草稿。
export function ColumnFilter({
    label,
    options,
    selected,
    apply,
    missing,
}: {
    label: string;
    options: Choices;
    selected: string[];
    apply: (items: string[]) => void;
    missing?: boolean;
}) {
    const [open, setOpen] = useState(false);
    const [expanded, setExpanded] = useState(false);
    const [draft, setDraft] = useState<string[]>([]);
    const [search, setSearch] = useState('');
    const anchor = useRef<HTMLButtonElement>(null);
    const popup = useRef<HTMLDivElement>(null);
    const normalize = (text: string) =>
        text
            .toLowerCase()
            .replace(/\s/g, '')
            .replace(label === '年级' ? /级$/ : /$/, '');
    const visible = Object.keys(options).filter((key) => normalize(options[key]).includes(normalize(search)));
    // 搜索框先定位，展开后仅在视口放不下整层时避让。
    useLayoutEffect(() => {
        if (!open) return;
        function position() {
            const panel = popup.current;
            const rect = anchor.current?.getBoundingClientRect();
            if (!panel || !rect) return;
            const mid = rect.left + rect.width / 2;
            const left = Math.max(8, Math.min(mid - panel.offsetWidth / 2, innerWidth - panel.offsetWidth - 8));
            const above = rect.top - 12 - 56;
            panel.dataset.below = String(above < 8);
            panel.style.setProperty('--pointer', Math.max(17, Math.min(panel.offsetWidth - 17, mid - left)) + 'px');
            panel.style.left = left + 'px';
            panel.style.top =
                Math.max(8, Math.min(above < 8 ? rect.bottom + 12 : above, innerHeight - panel.offsetHeight - 10)) +
                'px';
        }
        position();
        const outside = (event: Event) => {
            const node = event.target as Node;
            if (!popup.current?.contains(node) && !anchor.current?.contains(node)) setOpen(false);
        };
        document.addEventListener('pointerdown', outside, true);
        document.addEventListener('focusin', outside, true);
        window.addEventListener('resize', position);
        window.addEventListener('scroll', outside, true);
        return () => {
            document.removeEventListener('pointerdown', outside, true);
            document.removeEventListener('focusin', outside, true);
            window.removeEventListener('resize', position);
            window.removeEventListener('scroll', outside, true);
        };
    }, [open, expanded]);
    const count = visible.filter((key) => draft.includes(key)).length;
    useEffect(() => {
        if (!open) return;
        const escape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setOpen(false);
        };
        document.addEventListener('keydown', escape);
        return () => document.removeEventListener('keydown', escape);
    }, [open]);
    function confirm(items: string[]) {
        apply(items.length === Object.keys(options).length ? [] : items);
        setOpen(false);
    }
    const panel = (
        <div ref={popup} className="roster-filter" data-expanded={expanded}>
            {expanded ? (
                <>
                    <div className="roster-lookup">
                        <input
                            autoFocus
                            type="search"
                            aria-label={'搜索' + label}
                            placeholder="全部"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' && !e.nativeEvent.isComposing) confirm(draft);
                            }}
                        />
                        <SearchOutlined />
                    </div>
                    <div className="roster-options">
                        {missing ? (
                            <span>{label}数据待接口提供</span>
                        ) : !visible.length ? (
                            <span>暂无匹配项</span>
                        ) : (
                            <>
                                <Checkbox
                                    checked={count === visible.length}
                                    indeterminate={count > 0 && count < visible.length}
                                    onChange={(e) =>
                                        setDraft(
                                            e.target.checked
                                                ? [...new Set([...draft, ...visible])]
                                                : draft.filter((x) => !visible.includes(x)),
                                        )
                                    }
                                >
                                    {search ? '全选搜索结果' : '全选'}
                                </Checkbox>
                                {visible.map((key) => (
                                    <Checkbox
                                        key={key}
                                        checked={draft.includes(key)}
                                        onChange={(e) =>
                                            setDraft(
                                                e.target.checked ? [...draft, key] : draft.filter((x) => x !== key),
                                            )
                                        }
                                    >
                                        {options[key]}
                                    </Checkbox>
                                ))}
                            </>
                        )}
                    </div>
                    <div className="filter-actions">
                        <Button autoInsertSpace={false} type="text" onClick={() => confirm([])}>
                            重置
                        </Button>
                        <Button autoInsertSpace={false} type="primary" onClick={() => confirm(draft)}>
                            确认
                        </Button>
                    </div>
                </>
            ) : (
                <button
                    className="roster-trigger"
                    data-empty={!selected.length}
                    aria-label={label + '筛选选项'}
                    onKeyDown={(e) => {
                        if (e.key === 'ArrowDown') setExpanded(true);
                    }}
                    onClick={() => setExpanded(true)}
                >
                    <span>{selected.map((x) => options[x] ?? x).join('、') || '全部'}</span>
                    <DownOutlined />
                </button>
            )}
        </div>
    );
    return (
        <>
            <button
                ref={anchor}
                className="member-column-filter"
                aria-label={'筛选' + label}
                aria-pressed={!!selected.length}
                aria-expanded={open}
                onClick={() => {
                    setOpen(!open);
                    setExpanded(false);
                    setDraft(selected);
                    setSearch('');
                }}
            >
                {label}
                <FilterOutlined />
            </button>
            {open && createPortal(panel, document.body)}
        </>
    );
}

// 按首次确认的成员集合操作，回执中仅允许重试失败行。
export function TrainingBatch({
    rows,
    camp,
    close,
    refresh,
}: {
    rows: RosterMember[];
    camp: boolean;
    close: () => void;
    refresh: () => void;
}) {
    const [target, setTarget] = useState(camp ? 'in_training' : 'active');
    const [busy, setBusy] = useState(false);
    const lock = useRef(false);
    const [error, setError] = useState('');
    const [results, setResults] = useState<Awaited<ReturnType<typeof changeTraining>>>([]);
    const label = camp ? '参训状态' : '培训状态';
    const ids = results.length ? results.filter((x) => !x.ok).map((x) => x.id) : rows.map((x) => x.account_id);
    async function submit() {
        if (lock.current || camp || !ids.length) return;
        lock.current = true;
        setBusy(true);
        setError('');
        try {
            const updated = await changeTraining(ids, target);
            setResults((prev) => [...prev.filter((x) => x.ok), ...updated]);
            refresh();
        } catch (reason) {
            setError(String(reason));
        } finally {
            setBusy(false);
            lock.current = false;
        }
    }
    return (
        <Modal
            open
            centered
            width={365}
            rootClassName="roster-batch"
            title={'批量调整' + label}
            closable={false}
            mask={{ closable: false }}
            onCancel={() => {
                if (!busy) close();
            }}
            footer={
                <>
                    <Button autoInsertSpace={false} type="text" danger disabled={busy} onClick={close}>
                        {results.length ? '关闭' : '取消'}
                    </Button>
                    {!!ids.length && (
                        <Button type="primary" disabled={camp} loading={busy} onClick={submit}>
                            {results.length ? '重试失败项' : '确认调整'}
                        </Button>
                    )}
                </>
            }
        >
            <p>
                将为已选的 {rows.length} 名成员更新{label}。
            </p>
            <div>目标{label}</div>
            <RosterSelect
                label={'目标' + label}
                options={camp ? participation : training}
                value={target}
                change={setTarget}
                disabled={busy || !!results.length}
            />
            {camp && <Alert type="info" title="年度参训状态接口待接入，暂不能提交" />}
            {error && <Alert type="error" title={error} />}
            <div role="status">
                {results.map((item) => (
                    <p key={item.id}>
                        {rows.find((r) => r.account_id === item.id)?.name}　{item.text}
                    </p>
                ))}
            </div>
        </Modal>
    );
}
