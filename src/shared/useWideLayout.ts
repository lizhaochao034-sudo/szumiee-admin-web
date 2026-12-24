// 管理员后台页宽偏好与订阅。
import { useSyncExternalStore } from 'react';
const key = 'admin.console.layout.width';
const listeners = new Set<() => void>();
let preference: boolean | undefined;

function readWidth() {
    if (preference === undefined) {
        try {
            preference = localStorage.getItem(key) === 'wide';
        } catch {
            preference = false;
        }
    }
    return preference;
}
function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

// 存储被禁用时仍支持当前会话内切换。
export function useWideLayout() {
    return useSyncExternalStore(subscribe, readWidth, () => false);
}

// 保存并通知所有页宽控件。
export function updateWidth(next: boolean) {
    preference = next;
    try {
        localStorage.setItem(key, next ? 'wide' : 'standard');
    } catch {
        /* 存储不可用时保留内存值。 */
    }
    listeners.forEach((notify) => notify());
}
