// 表头筛选在确定前只更新暂选值，录入时保留跨搜索勾选。
import { useState, useRef, useLayoutEffect, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { DownOutlined, FilterOutlined, SearchOutlined } from '@ant-design/icons';
import { Button, Checkbox } from 'antd';
import './admin-filters.css';

type Choices = Record<string, string>;

// 选项由页面提供，空数组代表本列不限制。
export function AdminColumnFilter({
    label,
    options,
    selected,
    apply,
    missing,
    normalize = (text: string) => text.toLowerCase().replace(/\s/g, ''),
}: {
    label: string;
    options: Choices;
    selected: string[];
    apply: (items: string[]) => void;
    missing?: boolean;
    normalize?: (text: string) => string;
}) {
    const [host, setHost] = useState<Element | null>(null);
    const [open, setOpen] = useState(false);
    const [expanded, setExpanded] = useState(false);
    const [draft, setDraft] = useState<string[]>([]);
    const [search, setSearch] = useState('');
    const anchor = useRef<HTMLButtonElement>(null);
    const popup = useRef<HTMLDivElement>(null);
    const [composing, setComposing] = useState<string>();
    const visible = Object.keys(options).filter((key) => normalize(options[key]).includes(normalize(search)));
    // 搜索框先定位，展开后仅在视口放不下整层时避让。
    useLayoutEffect(() => {
        if (!open) return;
        function position() {
            const panel = popup.current;
            const rect = anchor.current?.getBoundingClientRect();
            if (!panel || !rect) return;
            const funnel = anchor.current?.querySelector('.anticon')?.getBoundingClientRect() ?? rect;
            const mid = funnel.left + funnel.width / 2;
            const left = Math.max(8, Math.min(mid - panel.offsetWidth / 2, innerWidth - panel.offsetWidth - 8));
            // 同一行预留相同的候选区，搜索与展开均不改变顶边。
            const above = rect.top - 12 - 58;
            const reserve = Math.min(380, innerHeight - 16);
            panel.dataset.below = String(above < 8);
            panel.style.setProperty('--pointer', Math.max(17, Math.min(panel.offsetWidth - 17, mid - left)) + 'px');
            panel.style.left = left + 'px';
            panel.style.top =
                Math.max(8, Math.min(above < 8 ? rect.bottom + 12 : above, innerHeight - reserve - 8)) + 'px';
        }
        position();
        const observer = new ResizeObserver(position);
        const table = anchor.current?.closest('table');
        if (table) observer.observe(table);
        popup.current?.querySelector<HTMLElement>('.roster-trigger')?.focus({ preventScroll: true });
        const outside = (event: Event) => {
            const node = event.target as Node;
            if (!popup.current?.contains(node) && !anchor.current?.contains(node)) setOpen(false);
        };
        document.addEventListener('pointerdown', outside, true);
        document.addEventListener('focusin', outside, true);
        window.addEventListener('resize', position);
        window.addEventListener('scroll', outside, true);
        return () => {
            observer.disconnect();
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
            if (event.key !== 'Escape' || event.isComposing) return;
            event.preventDefault();
            event.stopPropagation();
            if (expanded) {
                setExpanded(false);
                setDraft(selected);
                setSearch('');
                setComposing(undefined);
            } else {
                setOpen(false);
                anchor.current?.focus({ preventScroll: true });
            }
        };
        document.addEventListener('keydown', escape, true);
        return () => document.removeEventListener('keydown', escape, true);
    }, [open, expanded, selected]);
    function confirm(items: string[]) {
        const valid = items.filter((k) => Object.hasOwn(options, k));
        apply(valid.length === Object.keys(options).length ? [] : valid);
        anchor.current?.focus({ preventScroll: true });
        setOpen(false);
    }
    const panel = (
        <div
            ref={popup}
            role="group"
            aria-label={label + '筛选面板'}
            className="roster-filter"
            data-expanded={expanded}
        >
            {expanded ? (
                <>
                    <div className="roster-lookup">
                        <input
                            autoFocus
                            type="search"
                            aria-label={'搜索' + label}
                            placeholder="全部"
                            value={composing ?? search}
                            onCompositionStart={(e) => setComposing(e.currentTarget.value)}
                            onCompositionEnd={(e) => {
                                setComposing(undefined);
                                setSearch(e.currentTarget.value);
                            }}
                            onChange={(e) =>
                                composing !== undefined ? setComposing(e.target.value) : setSearch(e.target.value)
                            }
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' && !e.nativeEvent.isComposing && composing === undefined) {
                                    e.preventDefault();
                                    confirm(draft);
                                }
                            }}
                        />
                        {search && !composing && (
                            <button
                                type="button"
                                aria-label={'清空' + label + '筛选搜索'}
                                className="roster-clear-query"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={(e) => {
                                    setSearch('');
                                    e.currentTarget.parentElement?.querySelector('input')?.focus();
                                }}
                            >
                                ×
                            </button>
                        )}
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
                        <Button autoInsertSpace={false} onClick={() => confirm([])}>
                            重置
                        </Button>
                        <Button autoInsertSpace={false} type="primary" onClick={() => confirm(draft)}>
                            确定
                        </Button>
                    </div>
                </>
            ) : (
                <button
                    type="button"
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
                type="button"
                className="member-column-filter"
                aria-label={'筛选' + label}
                aria-pressed={!!selected.length}
                aria-expanded={open}
                onClick={() => {
                    setHost(anchor.current?.closest('.ant-modal-wrap,.ant-drawer-content') ?? null);
                    setOpen(!open);
                    setExpanded(false);
                    setDraft(selected);
                    setComposing(undefined);
                    setSearch('');
                }}
            >
                <span>{label}</span>
                <FilterOutlined />
            </button>
            {open && createPortal(panel, host ?? document.body)}
        </>
    );
}
