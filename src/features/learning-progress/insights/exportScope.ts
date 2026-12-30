// 当前、历史、集体与本页批量导出范围。只用完整的版本核对结果估算课程记录数。
import type { StudentDetail, StudentRosterRow } from '../model';
import { releaseKey, type AuditResult } from '../courseAudit';
import type { ReleasedCourse } from '../useReleasedStats';
import type { ExportAudience } from './learningActions';
import type { Insights } from './useInsights';

// 失败按路线隔离。同一账号只能匹配当前范围内的路线，冲突名单不生成导出键。
export function auditKeys(courses: ReleasedCourse[], entries: Map<string, AuditResult>, members: StudentRosterRow[]) {
    const index = new Map<string, string[]>();
    const memberRoutes = new Map(members.map((student) => [student['id'], student['routeId']]));
    const blocked = new Set(
        courses.flatMap((course) => {
            const result = entries.get(releaseKey(course));
            return result && 'data' in result ? [] : [course['route_id']];
        }),
    );
    for (const course of courses) {
        const key = releaseKey(course);
        const result = entries.get(key);
        if (blocked.has(course['route_id']) || !result || !('data' in result)) continue;
        const groups = result.data.groups;
        for (const person of [...groups.expected, ...(groups.history ?? [])]) {
            const id = person['account_id'];
            if (memberRoutes.get(id) !== course['route_id']) continue;
            const keys = index.get(id) ?? [];
            if (!keys.includes(key)) keys.push(key);
            index.set(id, keys);
        }
    }
    return index;
}

// 将导出对象绑定至预览时的身份、选择、查询、成员与课程版本。
function snapshot(scope: Omit<ExportAudience, 'scopeKey'>, identity: string, query: string): ExportAudience {
    const ids = scope.members.map((s) => [
        s['id'],
        s['account'],
        s['routeId'],
        s['training'],
        scope.courseKeys.get(s['id']),
    ]);
    return {
        ...scope,
        scopeKey: JSON.stringify([identity, query, scope.mode, scope.route, scope.school, scope.range, ids]),
    };
}

// 个人有权读取的课程详情作为旧 CSV 来源，历史课程保留其实际版本。
export function personalAudience(student: StudentDetail, identity: string) {
    const keys = student['courses'].map((c) =>
        JSON.stringify([c['id'], c['versionId'], c['version'], !!c['archived']]),
    );
    return snapshot(
        {
            mode: 'personal',
            members: [student],
            route: student['route'] || '未分配路线',
            school: student['school'] || '—',
            range: '个人当前及历史记录',
            courseKeys: new Map([[student['id'], keys]]),
        },
        identity,
        student['id'],
    );
}

// 批量只选当前页可勾选成员，集体只按完整筛选范围，不受勾选或预览阶段影响。
export function groupAudience(model: Insights, batch: boolean, history: boolean, identity: string) {
    const rows = batch ? model.current.filter((r) => model.selected.includes(r.student.id)) : model.visible;
    const eligible = rows
        .map((r) => r.student)
        .filter(
            (s) =>
                s.routePublished === true &&
                s.routeId &&
                (s.training === 'active' || (s.training === 'withdrawn' && (batch || history))),
        );
    const courseKeys = new Map(eligible.map((s) => [s.id, model.courseKeys.get(s.id) ?? []]));
    const filtered =
        model.query || model.school || model.include || Object.values(model.filters).some((values) => values.length);
    const range = batch
        ? '第 ' + model.page + ' 页已选成员'
        : filtered
          ? '已筛选成员'
          : model.routeId
            ? '当前路线成员'
            : '全部路线成员';
    const query = JSON.stringify([
        model.routeId,
        model.school,
        model.filters,
        model.query,
        model.include,
        batch ? model.page : null,
        history,
    ]);
    return snapshot(
        {
            mode: batch ? 'batch' : 'collective',
            members: eligible,
            route: model.route?.name || '全部路线',
            school: model.school || '全部院校',
            range,
            courseKeys,
        },
        identity,
        query,
    );
}
