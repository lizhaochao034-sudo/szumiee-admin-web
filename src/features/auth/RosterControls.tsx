// 成员列筛选的暂选层、共享单选框与批量调整回执。
import { useEffect, useLayoutEffect, useId, useRef, useState } from 'react';
import { Button, Alert } from 'antd';
import { AdminModal as Modal } from '../../shared/AdminModal';
import { AdminSelect } from '../../shared/AdminSelect';
import { DownOutlined } from '@ant-design/icons';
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
export { AdminColumnFilter as ColumnFilter } from '../../shared/AdminColumnFilter';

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
                    <Button autoInsertSpace={false} disabled={busy} onClick={close}>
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
            <AdminSelect
                aria-label={'目标' + label}
                options={Object.entries(camp ? participation : training).map(([value, text]) => ({
                    value,
                    label: text,
                }))}
                value={target}
                onChange={setTarget}
                disabled={busy || !!results.length}
                style={{ width: '100%', marginBlock: '6px 12px' }}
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
