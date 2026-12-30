// 普通名单按表体实际右缘给悬浮入口留空。侧栏动画可能只平移表格，因此同时观察正文容器。
import { useLayoutEffect, useRef, useState } from 'react';

export function useTableSpace(property: string, visible = true) {
    const table = useRef<HTMLDivElement>(null);
    const [width, setWidth] = useState(0);
    useLayoutEffect(() => {
        const el = table.current;
        if (!visible || !el) return;
        const host = el.parentElement;
        const scroll = el.closest('[data-admin-scroll]');
        const agent = document.querySelector('[aria-label="管理员 Agent"]');
        const resize = () => {
            const area = el.getBoundingClientRect();
            if (!area.width) return;
            const overlay = agent?.getBoundingClientRect();
            const reserve = overlay?.width ? Math.max(0, area.right - overlay.left + 12) : 0;
            host?.style.setProperty(property, reserve + 'px');
            setWidth(area.width);
        };
        // 末列仅露出一角时浏览器有时不再横滚。只跟随键盘焦点，鼠标按下时不移动热区。
        function revealAction(event: FocusEvent) {
            const target = event.target;
            if (
                el &&
                el.scrollWidth > el.clientWidth &&
                target instanceof HTMLElement &&
                target.matches('tbody td:last-child :focus-visible')
            ) {
                el.scrollLeft = el.scrollWidth;
            }
        }
        el.addEventListener('focusin', revealAction);
        resize();
        const observer = new ResizeObserver(resize);
        observer.observe(el);
        if (scroll) observer.observe(scroll);
        if (agent) observer.observe(agent);
        window.addEventListener('resize', resize);
        return () => {
            observer.disconnect();
            el.removeEventListener('focusin', revealAction);
            window.removeEventListener('resize', resize);
            host?.style.removeProperty(property);
        };
    }, [property, visible]);
    return { table, width };
}
