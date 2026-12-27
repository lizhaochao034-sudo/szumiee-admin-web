// 视图数据仅保存在当前账号的布局生命周期内，不写入浏览器存储。
import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef } from 'react';

type Check = () => 'busy' | 'dirty' | undefined;
type View = { memory: Map<string, unknown>; checks: Set<Check> };

// 身份变化时丢弃前一账号的列表选择、滚动位置和检查函数。
export function useAdminViewSession(identity: string) {
    return useMemo(() => ({ memory: new Map<string, unknown>(), checks: new Set<Check>(), identity }), [identity]);
}
export const ViewContext = createContext<View | null>(null);

// 仅保存页面指定的非敏感展示状态，按页面和对象区分。
export function useViewMemory<T>(key: string, scoped = false) {
    const view = useContext(ViewContext);
    const id = (scoped ? 'detail:' : 'page:') + key;
    const remember = useCallback(
        (next: T) => {
            view?.memory.set(id, next);
        },
        [view, id],
    );
    return { initial: view?.memory.get(id) as T | undefined, remember };
}

// 切换列表子页时保存可见位置，恢复后允许用户手动滚动。
export function useListPosition(key: string, visible: boolean) {
    const view = useContext(ViewContext);
    useLayoutEffect(() => {
        const host = document.querySelector<HTMLElement>('[data-admin-scroll]');
        if (!host || !visible || !view) return;
        const name = 'list:' + key;
        const position = Number(view.memory.get(name) ?? 0);
        host.scrollTop = position;
        const save = () => view.memory.set(name, host.scrollTop);
        host.addEventListener('scroll', save);
        return () => host.removeEventListener('scroll', save);
    }, [view, key, visible]);
}

// 同一课程在不同阶段的详情面板分别恢复。
export function usePanelPosition(key?: string | null, ready = true) {
    const view = useContext(ViewContext);
    const ref = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const el = ref.current;
        if (!key || !view || !el || !ready) return;
        const id = 'panel:' + key;
        el.scrollTop = Number(view.memory.get(id) ?? 0);
        const save = () => view.memory.set(id, el.scrollTop);
        el.addEventListener('scroll', save);
        return () => el.removeEventListener('scroll', save);
    }, [view, key, ready]);
    return ref;
}

// 登出前检查当前工作区是否仍有未提交的修改。
export function useLogoutCheck(check: Check) {
    const view = useContext(ViewContext);
    useLayoutEffect(() => {
        view?.checks.add(check);
        return () => {
            view?.checks.delete(check);
        };
    }, [view, check]);
}
