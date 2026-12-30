// 这是授权读取后使用的前端模型。当前服务没有整份数据，缺失时继续走旧版核对流程。
import type { ProgressCount, StudentRosterRow } from '../model';
import type { ReleasedCourse } from '../useReleasedStats';

export const groupStatuses = ['未开始', '学习中', '待汇报', '待确认', '汇报未通过', '已结课'] as const;
export type LearningStatus = (typeof groupStatuses)[number] | '待核对';
export type CourseFacts = {
    courseId: string;
    versionId: string;
    status: Exclude<LearningStatus, '待核对'>;
    expected: boolean;
    tutor?: string;
    required?: ProgressCount;
    prerequisites?: string[];
    blockedBy?: string;
    reportRequired?: boolean;
    reportResult?: string;
    reviewer?: string;
    method?: string;
    evidence?: string;
};
export type LearningFacts = {
    studentId: string;
    routeId: string;
    courses: readonly CourseFacts[];
    affiliation?: 'association' | 'camp';
    qualification?: string;
    events?: ReadonlyMap<string, { role: string; name: string }>;
};
export type FactLookup = (studentId: string) => LearningFacts | undefined;

// 读取源只允许查已获取的授权快照，不能由行渲染发起逐人网络请求。
export function matchingFacts(student: StudentRosterRow, lookup?: FactLookup) {
    if (!lookup || !student['routeId'] || student['routePublished'] !== true || student['training'] !== 'active')
        return;
    const entry = lookup(student['id']);
    if (entry?.studentId === student['id'] && entry.routeId === student['routeId']) return entry;
}

// 课程的状态、助教和必做分数是同一版本上的一条记录。重复、冲突或非法计数不填入页面。
export function courseFacts(entry: LearningFacts | undefined, course: ReleasedCourse) {
    if (!entry || entry.routeId !== course['route_id'] || !course['version_id']) return;
    const matches = entry.courses.filter(
        (f) => f.courseId === course['course_id'] && f.versionId === course['version_id'],
    );
    if (matches.length !== 1) return;
    const facts = matches[0];
    if (!groupStatuses.includes(facts.status) || typeof facts.expected !== 'boolean') return;
    if (facts.blockedBy && (facts.expected || facts.status !== '未开始')) return;
    const n = facts.required;
    if (
        n &&
        (!Number.isSafeInteger(n['done']) ||
            !Number.isSafeInteger(n['count']) ||
            n['done'] < 0 ||
            n['done'] > n['count'])
    )
        return;
    return facts;
}
