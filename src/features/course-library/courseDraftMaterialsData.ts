// 校验课程外链并合并待保存的资料。

import type { SharedCourseDetail } from '../learning-data/sharedCourseRepository';

// 仅用于校验选取后尚未保存的资料。文件名与长度不进入课程写入请求。
export type SelectedSource = { source?: { filename: string; size_bytes: number } };
export type Material = SharedCourseDetail['materials'][number] & SelectedSource;

// 识别可用的 HTTP 或 HTTPS 链接，供展示与重复检查。
export function readLink(raw: string | null) {
    const value = raw?.trim() ?? '';

    if (value.length > 2048 || !/^https?:\/\/[^/\\?#]/i.test(value) || /[\s\\]/.test(value)) return undefined;
    if (value.split('/')[2]?.split(/[?#]/)[0].includes('@')) return undefined;
    try {
        return new URL(value).href;
    } catch {
        return undefined;
    }
}
