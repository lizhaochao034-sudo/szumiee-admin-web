// 顶栏和个人设置使用相同的本地页宽偏好。
import { useWideLayout, updateWidth } from './useWideLayout';

import './layout-width.css';

function WidthIcon({ wide = false }: { wide?: boolean }) {
    return (
        <svg
            viewBox="0 0 20 20"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
            aria-hidden="true"
        >
            <rect x="1.5" y="3.5" width="17" height="13" rx="2" />
            <path d={wide ? 'M4 10h12m-2.5-2.5L16 10l-2.5 2.5m-7-5L4 10l2.5 2.5' : 'M6.5 4v12m7-12v12'} />
        </svg>
    );
}
// 同步显示当前布局，不触发路由切换。
export function LayoutWidth() {
    const wide = useWideLayout();
    return (
        <div className="admin-width-modes" role="group" aria-label="页面宽度">
            <button
                type="button"
                title="标准模式 · 最大宽度 1120 px"
                aria-pressed={!wide}
                onClick={() => updateWidth(false)}
            >
                <WidthIcon />
                标准
            </button>
            <button
                type="button"
                title="宽屏模式 · 最大宽度 1480 px"
                aria-pressed={wide}
                onClick={() => updateWidth(true)}
            >
                <WidthIcon wide />
                宽屏
            </button>
        </div>
    );
}
