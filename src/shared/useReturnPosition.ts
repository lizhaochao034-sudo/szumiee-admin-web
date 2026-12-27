// 从子页面回到已挂载的列表时，恢复原条目的焦点和滚动位置。
import { useLayoutEffect, useRef } from 'react';

// 记录离开列表前的位置，在可见时回到触发项。
export function useReturnPosition(hidden: boolean) {
    const from = useRef<{ target: HTMLElement; top: number } | null>(null);
    useLayoutEffect(() => {
        if (hidden) return;
        const state = from.current;
        if (!state) return;
        const frame = requestAnimationFrame(() => {
            const scroller = document.querySelector<HTMLElement>('[data-admin-scroll]');
            if (scroller) scroller.scrollTop = state.top;
            if (state.target.isConnected) state.target.focus({ preventScroll: true });
            from.current = null;
        });
        return () => cancelAnimationFrame(frame);
    }, [hidden]);
    return (target: HTMLElement) => {
        from.current = { target, top: target.closest('[data-admin-scroll]')?.scrollTop ?? 0 };
    };
}
