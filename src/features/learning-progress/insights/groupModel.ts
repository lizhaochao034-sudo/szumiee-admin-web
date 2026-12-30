// 群体进度与发布快照使用同一批应学账号。历史、进度缺数和版本不明分别处理。
import type { StudentRosterRow, ProgressCount } from '../model';
import type { AuditResult, AuditState } from '../courseAudit';
import type { ReleasedCourse } from '../useReleasedStats';
import { pageSize, type LearningStatus } from './rosterModel';

import { courseFacts, matchingFacts, type FactLookup } from './courseFacts';
export { groupStatuses } from './courseFacts';
export const groupKeys = ['courseGroup', 'groupStatus', 'groupQ', 'groupSchool', 'groupTutor', 'groupPage'];
export type GroupRow = {
    id: string;
    name: string;
    account: string;
    school: string;
    route: string;
    tutor: string;
    status: LearningStatus;
    required?: ProgressCount;
    verified?: boolean;
    method?: string;
    originalPercent: number | null;
};
const groupLabels: Record<AuditState, LearningStatus> = {
    not_started: '未开始',
    learning: '学习中',
    completed: '已结课',
    unknown: '待核对',
};

// 只按应学账号关联在训名单。旧核对组不提供必做分数，原进度仅作核对提示。
export function groupRows(
    course: ReleasedCourse,
    result: AuditResult | undefined,
    members: StudentRosterRow[],
    lookup?: FactLookup,
): GroupRow[] {
    if (!result || !('data' in result)) return [];
    const roster = new Map(
        members
            .filter((m) => m['routeId'] === course['route_id'] && m['training'] === 'active')
            .map((m) => [m['id'], m]),
    );
    const legacy = result.data.groups.expected.map((person) => {
        const id = person['account_id'];
        const member = roster.get(id);
        return {
            id,
            name: person['name'] || member?.['name'] || '未填写姓名',
            account: person['username'] || member?.['account'] || '',
            school: member?.['school'] ?? '—',
            route: course['route_name'],
            tutor: member?.['currentCourseId'] === course['course_id'] ? member['tutor'] || '—' : '—',
            status: groupLabels[result.states.get(id) ?? 'unknown'],
            originalPercent: person['percent'],
        };
    });
    if (!lookup || legacy.length !== course['expected']) return legacy;
    const detailed = legacy.map((row): GroupRow | undefined => {
        const member = roster.get(row.id);
        const facts = member && courseFacts(matchingFacts(member, lookup), course);
        if (!facts?.expected) return;
        if (row.status !== '待核对' && row.status !== facts.status) return;
        return {
            ...row,
            verified: true,
            tutor: facts.tutor || '—',
            required: facts.required,
            status: facts.status,
            method: facts.method,
        };
    });
    if (!detailed.every((x) => x !== undefined)) return legacy;
    // 状态数与发布统计必须完整守恒。旧接口缺失字段时保留原组，不把未知当零。
    if (
        detailed.filter((r) => r.status === '已结课').length !== course['completed'] ||
        detailed.filter((r) => r.status === '学习中').length !== course['learning']
    )
        return legacy;
    return detailed;
}

// 名单过滤只修改当前课程，统计标签始终以完整的课程范围为分母。
export function groupView(rows: GroupRow[], params: URLSearchParams) {
    const query = params.get('groupQ') ?? '';
    const search = query.trim().toLowerCase();
    const schools = params.getAll('groupSchool');
    const tutors = params.getAll('groupTutor');
    const selected = params.get('groupStatus') ?? '';
    const counts = new Map<LearningStatus, number>();
    const visible = rows.filter((row) => {
        counts.set(row['status'], (counts.get(row['status']) ?? 0) + 1);
        return (
            (!selected || row['status'] === selected) &&
            (!schools.length || schools.includes(row['school'])) &&
            (!tutors.length || tutors.includes(row['tutor'])) &&
            (!search || row['name'].toLowerCase().includes(search) || row['account'].toLowerCase().includes(search))
        );
    });
    const pages = Math.max(1, Math.ceil(visible.length / pageSize));
    const requested = Number(params.get('groupPage'));
    const page = Number.isSafeInteger(requested) ? Math.max(1, Math.min(requested, pages)) : 1;
    const start = (page - 1) * pageSize;
    const options = (field: 'school' | 'tutor', values: string[]) =>
        Object.fromEntries(
            [...new Set([...rows.map((r) => r[field]), ...values])].map((value) => [
                value,
                value === '—' ? '待核对' : value,
            ]),
        );
    return {
        page,
        pages,
        visible,
        query,
        selected,
        schools,
        tutors,
        counts,
        current: visible.slice(start, start + pageSize),
        schoolChoices: options('school', schools),
        tutorChoices: options('tutor', tutors),
    };
}

// 整条路线只选一次校名和路线名的预留宽度，避免按当前课或分页重排列。
export function groupWidths(members: StudentRosterRow[], routeId: string, routeName: string) {
    const lengths = new Set(
        members.filter((m) => !routeId || m['routeId'] === routeId).map((m) => m['school']?.length ?? 0),
    );
    const school = Math.max(4, ...lengths);
    // 13px 正文字号下数字约 7px，训练营年份不能按全宽汉字计入。
    const routeWidth = Array.from(routeName).reduce((width, ch) => width + (/[\x20-\x7e]/.test(ch) ? 7 : 13), 0);
    return {
        '--li-school-extra': Math.min(78, (school - 4) * 13) + 'px',
        '--li-route-extra': Math.max(-65, Math.min(65, routeWidth - 156)) + 'px',
    };
}
