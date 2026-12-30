// 同批次选课保留原有依赖顺序。独立复制在接入事务接口前只形成只读的本地安排。
import { referencingRoutes, routeLabel } from '../course-library/courseEditorModel';
import { prerequisites } from '../learning-data/routeDraftRelations';
import type { CourseRecord, CourseRef, RouteContent, RouteRecord } from '../learning-data/types';

// 保存条件与页面提示共用一份差异。未返回旧版本时不推测版本号，也不把目录版本当成已发布版本。
export function referenceUpdates(content: RouteContent | null | undefined, courses: CourseRecord[]) {
    if (!content) return [];
    const directory = new Map(courses.map((course) => [course.course_id, course]));
    const updates = new Map<string, string>();
    for (const stage of content.stages) {
        for (const item of stage.courses) {
            const course = directory.get(item.course_id);
            const current = item.sharedVersionNumber;
            const next = course?.availableNumber;
            if (course?.databaseStatus !== 'active' || !next || next <= (current ?? 0)) continue;
            const name = course.databaseContent?.name || item.sharedVersionName || '未命名课程';
            const from = current ? '路线引用 v' + current : '路线引用版本待核对';
            updates.set(item.course_id, '「' + name + '」' + from + '，课程库可用 v' + next);
        }
    }
    return [...updates.values()];
}

// 多路线引用不能证明归属。选择时显示全部来源，避免把源课程当作副本修改。
export function courseSource(routes: RouteRecord[], courseId: string, routeId?: string) {
    const related = referencingRoutes(routes, courseId);
    const foreign = related.filter((route) => route['route_id'] !== routeId);
    const sources = foreign.flatMap((route) => {
        const find = (content: RouteRecord['draft']) =>
            content?.['stages'].flatMap((s) => s['courses']).find((c) => c['course_id'] === courseId);
        return find(route['draft']) ?? find(route['published']) ?? [];
    });
    const unique = sources.length === 1 ? sources[0] : undefined;
    return {
        related,
        origin: foreign.map(routeLabel).join('、'),
        incomplete: foreign.length > 0 && (!unique || !!unique['prerequisitesUnknown']),
        dependencies: unique ? prerequisites(unique) : [],
    };
}

// 未带入的依赖单独返回供确认。无环时，仅对本批依赖排序，不改变其余已添加课程。
export function planCourseSelection(
    ids: string[],
    sources: Map<string, ReturnType<typeof courseSource>>,
    shared: boolean,
) {
    const pending = new Set(ids);
    const missing = new Set<string>();
    const unknown: string[] = [];
    const refs: CourseRef[] = [];
    const cycle = new Set<string>();
    function visit(id: string): boolean {
        if (!pending.has(id)) return true;
        if (cycle.has(id)) return false;
        cycle.add(id);
        const source = sources.get(id);
        const next: CourseRef = { course_id: id, prerequisite_id: null, version: 0 };
        if (source?.['origin'] && !shared) {
            next['copySource'] = source['origin'];
            if (source['incomplete']) unknown.push(id);
            const keep: string[] = [];
            for (const parent of source['dependencies']) {
                if (!ids.includes(parent)) missing.add(parent);
                else {
                    if (!visit(parent)) return false;
                    keep.push(parent);
                }
            }
            if (keep.length) next['plannedPrerequisites'] = keep;
        }
        refs.push(next);
        pending.delete(id);
        cycle.delete(id);
        return true;
    }
    const invalid = !ids.every(visit);
    return { refs, invalid, unknown, missing: [...missing] };
}
