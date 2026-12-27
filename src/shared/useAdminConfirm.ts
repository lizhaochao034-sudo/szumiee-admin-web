// 使用当前应用的上下文，二次确认与普通弹窗共用主题。
import { App } from 'antd';
import { useCallback, useRef } from 'react';

// 父层的开场动画可能晚于二次确认结束。只拦截父面板本身的程序回焦，保留用户在确认中的选择。
function preserveConfirmationFocus(event: FocusEvent) {
    const control = event.relatedTarget;
    if (control instanceof HTMLElement && control.closest('.ant-modal-confirm')) {
        control.focus({ preventScroll: true });
    }
}

// 在当前主题中打开二次确认。只有明确点击危险操作才返回 true。
export function useAdminConfirm() {
    const { modal } = App.useApp();
    const active = useRef(false);
    return useCallback(
        async (title: string, okText = '放弃修改', options?: { content: string; cancelText?: string }) => {
            // 关闭动画完成前拒绝同一处重复触发，防止一次确认让多个调用方继续执行。
            if (active.current) return false;
            active.current = true;
            // 等待二次确认完全关闭并恢复原焦点，再由调用方决定是否卸载父层。
            const parent = document.activeElement?.closest<HTMLElement>('.ant-modal[role="dialog"]');
            parent?.addEventListener('focus', preserveConfirmationFocus);
            let accepted = false;
            try {
                return await new Promise<boolean>((resolve) => {
                    modal.confirm({
                        className: 'admin-draft-confirm',
                        onOk: () => {
                            accepted = true;
                        },
                        afterClose: () => resolve(accepted),
                        title,
                        centered: true,
                        width: 416,
                        okText,
                        cancelText: options?.cancelText ?? '取消',
                        content: options?.content,
                        okType: 'default',
                        okButtonProps: { danger: true, autoInsertSpace: false },
                        cancelButtonProps: { autoInsertSpace: false },
                        // 焦点锁已将焦点置于首个可用按钮「取消」。禁用 ActionButton 的延迟抢焦。
                        // Ant Design 6.7 对嵌套的 null 仍回退到旧字段，须同时置空。
                        focusable: { autoFocusButton: null },
                        autoFocusButton: null,
                    });
                });
            } finally {
                parent?.removeEventListener('focus', preserveConfirmationFocus);
                active.current = false;
            }
        },
        [modal],
    );
}
