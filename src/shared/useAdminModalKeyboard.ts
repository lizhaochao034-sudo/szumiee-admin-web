// 保持后台弹窗的键盘焦点循环，兼容普通弹窗及应用层二次确认。
import { useEffect } from 'react';

// 补上浏览器从页面最后一个控件转到地址栏的边界。中间的 Tab、已消费的按键及浮层交给原组件。
function cycleDialogBoundary(event: KeyboardEvent) {
    if (event.key !== 'Tab' || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target;
    if (!(target instanceof HTMLElement) || target !== document.activeElement) return;
    const dialog = target.closest<HTMLElement>('.ant-modal[role="dialog"]');
    if (!dialog) return;
    const controls = Array.from(
        dialog.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], [contenteditable], [tabindex]'),
    ).filter((node) => {
        if (node.tabIndex < 0 || node.matches(':disabled') || node.closest('[inert]')) return false;
        return node.getClientRects().length > 0 && getComputedStyle(node).visibility === 'visible';
    });
    // 同名的单选组只产生一个制表停靠点。已有选项时，浏览器跳过未选中的按钮。
    const stops = controls.filter((node) => {
        if (!(node instanceof HTMLInputElement) || node.type !== 'radio' || !node.name || node.checked) return true;
        return !controls.some(
            (other) =>
                other instanceof HTMLInputElement &&
                other.type === 'radio' &&
                other.name === node.name &&
                other.form === node.form &&
                other.checked,
        );
    });
    const first = stops[0];
    const last = stops[stops.length - 1];
    if (!first || !last) {
        event.preventDefault();
        return;
    }
    if (target === (event.shiftKey ? first : last) || (target === dialog && event.shiftKey)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
    }
}

// 在应用根部安装一次，同时覆盖 App.useApp() 挂载的确认框。
export function useAdminModalKeyboard() {
    useEffect(() => {
        document.addEventListener('keydown', cycleDialogBoundary);
        return () => document.removeEventListener('keydown', cycleDialogBoundary);
    }, []);
}
