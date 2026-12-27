// 弹窗使用可见视口坐标，避免双指缩放或软键盘改变可见范围时偏移。
import { useLayoutEffect } from 'react';

// 遮罩保留全屏覆盖。仅弹窗容器使用偏移和尺寸，普通页面、抽屉和下拉不参与。
export function useAdminModalViewport() {
    useLayoutEffect(() => {
        const viewport = window.visualViewport;
        if (!viewport) return;
        const style = document.documentElement.style;
        const sync = () => {
            if (!viewport.width || !viewport.height) return;
            style.setProperty('--admin-modal-left', viewport.offsetLeft + 'px');
            style.setProperty('--admin-modal-top', viewport.offsetTop + 'px');
            style.setProperty('--admin-modal-width', viewport.width + 'px');
            style.setProperty('--admin-modal-height', viewport.height + 'px');
        };

        sync();
        viewport.addEventListener('resize', sync);
        viewport.addEventListener('scroll', sync);
        return () => {
            viewport.removeEventListener('resize', sync);
            viewport.removeEventListener('scroll', sync);
            for (const key of ['left', 'top', 'width', 'height']) {
                style.removeProperty('--admin-modal-' + key);
            }
        };
    }, []);
}
