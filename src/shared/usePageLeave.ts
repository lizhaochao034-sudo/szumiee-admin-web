// 页面级离开提示。工作区已有统一拦截时改用 useLocalDraft 登记。
import { useCallback, useEffect } from 'react';
import { useBeforeUnload, useBlocker } from 'react-router';
import { useAdminConfirm } from './useAdminConfirm';
import { useLogoutCheck } from './adminViewSession';

// 有未保存的改动时确认离开，保存期间拦截导航。
export function usePageLeave(dirty: boolean, saving: boolean) {
    const ask = useAdminConfirm();
    const blocker = useBlocker(dirty || saving);
    useLogoutCheck(() => (saving ? 'busy' : dirty ? 'dirty' : undefined));
    useBeforeUnload(
        useCallback(
            (event) => {
                if (dirty || saving) event.preventDefault();
            },
            [dirty, saving],
        ),
    );
    useEffect(() => {
        if (blocker.state !== 'blocked') return;
        if (saving) {
            blocker.reset();
            return;
        }
        void ask('放弃未保存的修改并离开？').then((ok) => {
            if (ok) blocker.proceed();
            else blocker.reset();
        });
    }, [ask, blocker, saving]);
}
