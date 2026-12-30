// 本地试排与正式单值契约分开。未经回读确认的前置、独立副本不能进入保存请求。
import type { CourseRef, RouteContent, Stage } from './types';

// 旧记录只使用原有单值，不因切换编辑模式创建新的依赖。
export function prerequisites(ref: CourseRef) {
    return ref['plannedPrerequisites'] ?? (ref['prerequisite_id'] ? [ref['prerequisite_id']] : []);
}

// 恢复原始选择时清除本地试排标记，避免无意义的脏状态。
export function withPrerequisites(ref: CourseRef, ids: string[]): CourseRef {
    const next = { ...ref };
    const original = ref['prerequisite_id'];
    if (original ? ids.length === 1 && ids[0] === original : ids.length === 0) {
        delete next['plannedPrerequisites'];
    } else {
        next['plannedPrerequisites'] = ids;
    }
    return next;
}

// 移除课程或阶段时只删除对应边。旧版单值删除按既有清理逻辑保留。
export function clearPrerequisites(stages: Stage[], removed: Set<string>): Stage[] {
    return stages.map((stage) => ({
        ...stage,
        courses: stage['courses'].map((ref) => {
            const ids = prerequisites(ref);
            const kept = ids.filter((id) => !removed.has(id));
            if (ids.length === kept.length && !removed.has(ref['prerequisite_id'] ?? '')) return ref;
            const original = removed.has(ref['prerequisite_id'] ?? '') ? null : ref['prerequisite_id'];
            return withPrerequisites({ ...ref, prerequisite_id: original }, kept);
        }),
    }));
}

// 在发起任何版本查询或写请求前检查，不发送本地试排字段，也不降级为单值。
export function routeWriteLimit(content: RouteContent) {
    const all = content['stages'].flatMap((s) => s['courses']);
    if (all.some((ref) => ref['copySource'])) {
        return '当前接口无法创建独立课程副本。请先移除待复制课程，再保存其他调整。';
    }
    if (all.some((ref) => ref['plannedPrerequisites'])) {
        return '前置课程仅供本次试排，当前接口无法完整保存并回读。请还原前置后再保存其他调整。';
    }
    return '';
}
