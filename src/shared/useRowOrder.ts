// 通过手柄调整记录顺序，使用稳定标识让输入值、校验和选择跟随记录。
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

// 拖动和键盘排序共用行标识及同一套移动规则。
export function useRowOrder<T extends { key: string }>(
    rows: T[],
    apply: (next: T[], moved: T) => void,
    disabled: boolean,
) {
    const source = useRef<string | null>(null);
    const [over, setOver] = useState<string | null>(null);
    const index = (key: string | null) => rows.findIndex((row) => row.key === key);
    function move(key: string, to: number, handle: HTMLElement) {
        const from = index(key);
        if (disabled || from < 0 || from === to || to < 0 || to >= rows.length) return;
        const next = rows.slice();
        const [record] = next.splice(from, 1);
        next.splice(to, 0, record);
        apply(next, record);
        // 浏览器在移动带焦点的节点时可能丢失焦点，按同一个手柄恢复。
        requestAnimationFrame(() => {
            if (handle.isConnected && (document.activeElement === document.body || document.activeElement === handle)) {
                handle.focus({ preventScroll: true });
                handle.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            }
        });
    }
    function clear() {
        source.current = null;
        setOver(null);
    }
    function target(e: PointerEvent<HTMLElement>) {
        const el = document.elementFromPoint(e.clientX, e.clientY);
        const row = el?.closest<HTMLElement>('[data-sort-key]');
        if (!row || row.parentElement !== e.currentTarget.closest('[data-sort-key]')?.parentElement) return null;
        return row.dataset.sortKey ?? null;
    }
    function grip(key: string) {
        return {
            style: { touchAction: 'none' },
            onKeyDown(e: KeyboardEvent<HTMLElement>) {
                if (e.key === 'Escape') clear();
                if (disabled || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
                e.preventDefault();
                move(key, index(key) + (e.key === 'ArrowUp' ? -1 : 1), e.currentTarget);
            },
            onPointerDown(e: PointerEvent<HTMLElement>) {
                if (disabled || e.button !== 0 || !e.isPrimary) return;
                source.current = key;
                e.currentTarget.setPointerCapture(e.pointerId);
            },
            onPointerMove(e: PointerEvent<HTMLElement>) {
                if (source.current !== key) return;
                setOver(target(e));
            },
            onPointerUp(e: PointerEvent<HTMLElement>) {
                if (source.current === key) move(key, index(target(e)), e.currentTarget);
                clear();
            },
            onPointerCancel: clear,
            onLostPointerCapture: clear,
        };
    }
    function marker(key: string) {
        return {
            'data-sort-key': key,
            'data-dragging': over && source.current === key ? 'true' : undefined,
            'data-drop':
                key === over && key !== source.current
                    ? index(source.current) < index(key)
                        ? 'after'
                        : 'before'
                    : undefined,
        };
    }
    return { grip, marker };
}
