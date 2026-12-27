// 后台弹窗沿用 Ant Design 的完整视口定位、焦点管理、滚动锁和主题。
import { Modal, type ModalProps } from 'antd';
import { useId, useLayoutEffect, type RefObject } from 'react';

// 危险确认在进入时优先聚焦本层取消按钮，不改变其他弹窗自行声明的焦点。
export function AdminModal({
    okButtonProps,
    cancelButtonProps,
    afterOpenChange,
    returnFocus,
    ...props
}: ModalProps & { returnFocus?: RefObject<HTMLElement | null> }) {
    const id = useId();
    // 条件渲染的弹窗会直接卸载，补足没有关闭动画时的回焦。已由业务定位的首错等保留原焦点。
    useLayoutEffect(() => {
        if (!props.open || !(document.activeElement instanceof HTMLElement)) return;
        // 选择文件后读表时按钮会被禁用，浏览器可能已经把焦点移到文档根节点。
        const trigger = returnFocus?.current ?? document.activeElement;
        return () => {
            requestAnimationFrame(() => {
                if (trigger.isConnected && document.activeElement === document.body) {
                    trigger.focus({ preventScroll: true });
                }
            });
        };
    }, [props.open, returnFocus]);
    const safeId = cancelButtonProps?.id ?? id;
    const focusCancel = okButtonProps?.danger === true && !cancelButtonProps?.disabled;
    return (
        <Modal
            {...props}
            centered
            okButtonProps={okButtonProps}
            cancelButtonProps={{ ...cancelButtonProps, id: safeId }}
            afterOpenChange={(open) => {
                if (open && focusCancel) {
                    const safe = document.getElementById(safeId);
                    const active = document.activeElement;
                    if (
                        safe?.closest('[role="dialog"]')?.contains(active) &&
                        active?.matches('[role="dialog"], .ant-modal-close')
                    ) {
                        safe.focus({ preventScroll: true });
                    }
                }
                afterOpenChange?.(open);
            }}
        />
    );
}
