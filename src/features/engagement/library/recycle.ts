// 回收站接入边界。服务端契约确认后提供适配器，现有归档接口不能作为替代。
import { referenceName, type DiskRow } from './data';
import type { Folder } from './folders';
import { refreshLibraryFile } from '../libraryFiles';

export interface Removed {
    id: string;
    item: DiskRow;
    original: string;
    path: Folder[] | null;
    at: string;
    by: string;
    expires: string;
}
export type Outcome = { id: string; state: 'success' | 'failed' | 'skipped'; reason?: string };
export type RestoreItem = { id: string; path: Folder[]; title: string };
export type Protection = { key: string; reason?: string };

// 空引用、权限不可读、服务端检查失败需分别处理。提交必须由服务端再检查引用和版本。
export interface RecycleService {
    count: (signal: AbortSignal) => Promise<number>;
    list: (signal: AbortSignal) => Promise<Removed[]>;
    inspect: (items: DiskRow[], signal: AbortSignal) => Promise<Protection[]>;
    remove: (items: DiskRow[]) => Promise<Outcome[]>;
    restore: (items: RestoreItem[]) => Promise<Outcome[]>;
    destroy: (ids: string[] | 'all') => Promise<Outcome[]>;
}

// 无完整删除服务时仅展示可确认的引用，不能放行任何删除请求。
export async function knownProtection(item: DiskRow, signal: AbortSignal) {
    if ('name' in item) return '目录递归引用检查待接入';
    try {
        const file = await refreshLibraryFile(item, signal);
        const sources = new Set(file.course_usages?.map((x) => x.course_name));
        for (const ref of file.references) {
            if (ref.kind !== 'course' || !file.course_usages?.length) sources.add(referenceName(ref.kind, 'delete'));
        }
        if (sources.size) return '正在使用：' + file.title + '（' + [...sources].join('、') + '）';
        if (item.reference_count) return '正在使用，请先在对应模块解除引用。';
        if (file.course_usages == null) return '引用信息暂不可用';
        return '';
    } catch {
        return '引用检查失败，请刷新后重试。';
    }
}

export function summarize(result: Outcome[]) {
    const count = (state: Outcome['state']) => result.filter((x) => x.state === state).length;
    return '成功 ' + count('success') + ' 项，失败 ' + count('failed') + ' 项，跳过 ' + count('skipped') + ' 项';
}

// 服务端少返回某一项时不能将该项标记为成功。
export function reconcile(ids: string[], result: Outcome[]): Outcome[] {
    return ids.map(
        (id) => result.find((x) => x.id === id) ?? { id, state: 'failed', reason: '结果未确认，请刷新核对。' },
    );
}
