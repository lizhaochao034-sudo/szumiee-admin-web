// 学习情况的授权范围、同课组合条件和名单计数。缺少版本或分组时不使用单课百分比代替路线进度。
import type { StudentRosterRow, ProgressCount } from '../model';
import { releaseKey, type AuditResult } from '../courseAudit';
import type { ReleasedCourse } from '../useReleasedStats';
import { fieldKeys, fieldValue, optionLabel, type Field } from '../roster/filters';
import { exampleRouteId } from '../../learning-data/sharedLearningSnapshot';

import { courseFacts, matchingFacts, type FactLookup, type LearningStatus } from './courseFacts';
export type { LearningStatus } from './courseFacts';
export type ActiveCourse = { id?: string; name: string; tutor?: string; status?: LearningStatus };
export type InsightRow = {
    student: StudentRosterRow;
    courses: ActiveCourse[];
    progress?: ProgressCount;
    reason?: string;
};
export type RouteChoice = { id: string; name: string; published?: boolean };
export type ListFilters = Record<Field, string[]>;
export const pageSize = 20;
export const allRoutes = '*';
export const missingCourse = '暂无在学课程';
export const missingTutor = '待分配';
export const rosterLabels = {
    school: '学校',
    grade: '年级',
    department: '部门',
    identity: '身份',
    stage: '学习阶段',
    course: '在学课程',
    progress: '路线进度',
    tutor: '负责助教',
};

// 名单 id 即账号 ID，姓名、学号、学校和课程显示名均不能作关联键。
export function isLearning(student: StudentRosterRow) {
    return (
        student['training'] === 'active' &&
        student['routePublished'] === true &&
        !!student['routeId'] &&
        student['routeId'] !== exampleRouteId
    );
}

// 专项规则复审前沿用 DEC-083 的分组估算，仅作概况显示，不参与权限或范围判断。
export function memberSummary(students: StudentRosterRow[], lookup?: FactLookup) {
    const active = students.filter(isLearning);
    const affiliations = active.map((s) => matchingFacts(s, lookup)?.affiliation);
    const verified = active.length > 0 && affiliations.every((a) => a === 'camp' || a === 'association');
    return {
        total: active.length,
        verified,
        association: verified
            ? affiliations.filter((a) => a === 'association').length
            : active.filter((s) => s['school'] === '深圳大学' && !s['campDepartments']?.length).length,
        camp: verified
            ? affiliations.filter((a) => a === 'camp').length
            : active.filter((s) => s['campDepartments']?.length).length,
        first: active.filter((s) => s['stage'] === '初阶').length,
        second: active.filter((s) => s['stage'] === '中阶').length,
    };
}

// 不丢旧的未发布路线入口，也不把同名路线折叠。
export function getRoutes(rows: StudentRosterRow[]) {
    const choices = new Map<string, RouteChoice>();
    for (const student of rows) {
        const id = student['routeId'];
        if (!id || id === exampleRouteId || !student['route']) continue;
        choices.set(id, { id, name: student['route'], published: student['routePublished'] });
    }
    return [...choices.values()];
}

// 院校和路线作用于名单与课程卡。未分配学员仅在扩展范围出现，已退出不能穿透路线。
export function inScope(row: StudentRosterRow, routeId: string, school: string, include: boolean) {
    if (school && row['school'] !== school) return false;
    if (routeId && row['routeId'] && row['routeId'] !== routeId) return false;
    if (!row['routeId'] || row['training'] !== 'active') return include;
    return true;
}

// 只在课程和当前用户都匹配时使用负责助教。全路线分母缺数、版本不明或待核对时不展示推算值。
export function enrichStudent(
    student: StudentRosterRow,
    courses: ReleasedCourse[],
    audits: Map<string, AuditResult>,
    lookup?: FactLookup,
): InsightRow {
    const route = courses.filter((item) => item['route_id'] === student['routeId']);
    // 有完整且一致的逐课状态时，用正式结课门数除以整条路线的课程数。
    const evidence = matchingFacts(student, lookup);
    if (evidence && route.length) {
        const items = route.map((item) => courseFacts(evidence, item));
        if (items.every((f) => f !== undefined) && new Set(route.map((c) => c['course_id'])).size === route.length) {
            const filtered = items.flatMap((item, i): ActiveCourse[] => {
                if (item.status === '已结课' || item.status === '未开始') return [];
                return [{ id: item.courseId, name: route[i]['name'], status: item.status, tutor: item.tutor }];
            });
            return {
                student,
                courses: filtered,
                progress: { done: items.filter((f) => f.status === '已结课').length, count: route.length },
            };
        }
    }
    const active: ActiveCourse[] = [];
    let done = 0;
    let complete = !!route.length && isLearning(student);
    let currentFound = false;
    for (const course of route) {
        const result = audits.get(releaseKey(course));
        const state = result && 'states' in result ? result.states.get(student['id']) : undefined;
        if (!state || state === 'unknown') complete = false;
        if (state === 'completed') done++;
        const current = student['currentCourseId'] === course['course_id'];
        if (current && state && state !== 'unknown') currentFound = true;
        if (state !== 'learning') continue;
        active.push({
            id: course['course_id'],
            name: course['name'],
            status: '学习中',
            tutor: current ? student['tutor'] : undefined,
        });
    }
    if (student['currentCourse'] && !currentFound && !complete && !active.length) {
        const needsReview = route.some((course) => {
            const record = audits.get(releaseKey(course));
            return student['currentCourseId'] === course['course_id'] && record && 'error' in record && record.review;
        });
        active.push({
            id: student['currentCourseId'],
            name: student['currentCourse'],
            tutor: student['tutor'],
            status: needsReview ? '待核对' : undefined,
        });
    }
    const reason = !student['routeId']
        ? '未分配路线'
        : student['training'] === 'withdrawn'
          ? '已退出'
          : student['routePublished'] !== true
            ? '路线未发布或待核对'
            : student['training'] !== 'active'
              ? '培训状态待核对'
              : undefined;
    return {
        student,
        courses: reason ? [] : active,
        reason,
        progress: complete ? { done, count: route.length } : undefined,
    };
}

// 进度条件使用实际分子分母，避免四舍五入把接近完成判为全部完成。
export function progressKey(count?: ProgressCount) {
    return !count?.['count'] ? 'unknown' : !count['done'] ? '0' : count['done'] === count['count'] ? '100' : '1';
}

function values(row: InsightRow, key: Field): string[] {
    const student = row['student'];
    switch (key) {
        case 'department':
            return [...new Set([fieldValue(student, key), ...(student['campDepartments'] ?? [])])];
        case 'identity':
            return student['identities']?.length ? student['identities'] : ['未记录身份'];
        case 'course':
            return row['courses'].length ? row['courses'].map((c) => c['name']) : [missingCourse];
        case 'tutor':
            return row['courses'].length ? row['courses'].map((c) => c['tutor'] ?? missingTutor) : [missingTutor];
        case 'progress':
            return [progressKey(row['progress'])];
        default:
            return [fieldValue(student, key)];
    }
}

// 兼容旧名单链接的搜索和各列参数。
export function listFilters(params: URLSearchParams): ListFilters {
    return Object.fromEntries(fieldKeys.map((key) => [key, params.getAll(key)])) as ListFilters;
}

export function columnChoices(rows: InsightRow[], filters: ListFilters, field: Field) {
    const extra = field === 'progress' ? ['0', '1', '100', 'unknown'] : [];
    const choices = new Set([...rows.flatMap((row) => values(row, field)), ...extra, ...filters[field]]);
    return Object.fromEntries([...choices].map((key) => [key, optionLabel(field, key)]));
}

// 课程与助教必须来自同一条并行记录。命中项提前显示，其余记录保留在原学员下。
export function filterRoster(rows: InsightRow[], query: string, filters: ListFilters) {
    const search = query.trim().toLowerCase();
    const match = (key: Field, value: string) => !filters[key].length || filters[key].includes(value);
    const test = (course?: ActiveCourse) =>
        match('course', course?.['name'] ?? missingCourse) && match('tutor', course?.['tutor'] ?? missingTutor);
    return rows.flatMap((row) => {
        const member = row['student'];
        if (![member['name'], member['account']].some((x) => x.toLowerCase().includes(search))) return [];
        if (
            fieldKeys.some(
                (key) =>
                    key !== 'course' &&
                    key !== 'tutor' &&
                    filters[key].length &&
                    !values(row, key).some((value) => match(key, value)),
            )
        )
            return [];
        const items = row['courses'];
        if (!items.length) return test() ? [row] : [];
        const matches = items.filter(test);
        return matches.length ? [{ ...row, courses: [...matches, ...items.filter((item) => !test(item))] }] : [];
    });
}
