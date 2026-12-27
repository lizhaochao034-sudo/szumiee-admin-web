// 一个工作区内各弹窗单独登记草稿和提交状态，由页面统一拦截导航。
import { createContext, useCallback, useContext, useLayoutEffect, useState } from 'react';

type State = { dirty: boolean; saving: boolean };
type Entries = Map<symbol, State>;
const DraftContext = createContext<Entries | null>(null);
export const AdminDraftScope = DraftContext.Provider;

// 返回读取最新状态的函数，避免切换目标时捕获旧草稿。
export function useDraftScope() {
    const [entries] = useState<Entries>(() => new Map());
    const pending = useCallback(() => entries.size > 0, [entries]);
    const busy = useCallback(() => Array.from(entries.values()).some((item) => item.saving), [entries]);
    return { entries, pending, busy };
}

// 关闭某个弹窗时只撤销它自己的登记。
export function useLocalDraft(dirty: boolean, saving = false) {
    const entries = useContext(DraftContext);
    useLayoutEffect(() => {
        if (!entries || (!dirty && !saving)) return;
        const key = Symbol();
        entries.set(key, { dirty, saving });
        return () => {
            entries.delete(key);
        };
    }, [entries, dirty, saving]);
}
