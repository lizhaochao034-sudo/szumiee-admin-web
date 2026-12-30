// 将发布课的核对分组按稳定账号索引。核对百分比是旧版本进度，不能代替必做进度。
import { readProgress } from './progressApi';
import type { ReleasedCourse } from './useReleasedStats';

export type AuditPerson = { account_id: string; name: string | null; username: string | null; percent: number | null };
export type AuditState = 'learning' | 'completed' | 'not_started' | 'unknown';
export type CourseAudit = Pick<ReleasedCourse, 'expected' | 'learning' | 'completed' | 'completion_percent'> & {
    groups: {
        expected: AuditPerson[];
        learning: AuditPerson[] | null;
        completed: AuditPerson[] | null;
        not_started: AuditPerson[] | null;
        unknown: AuditPerson[];
        history: AuditPerson[] | null;
    };
};
type AuditSnapshot = { data: CourseAudit; states: Map<string, AuditState> };
// 人数冲突仍保留通过格式校验的原名单，供群体页只读比对。主名单计算和导出只认成功分支。
export type AuditResult = AuditSnapshot | { error: string; refreshStats?: boolean; review?: AuditSnapshot };

// 同名课、不同路线和版本分开缓存，院校切换在上一层丢弃旧范围。
export function releaseKey(course: ReleasedCourse) {
    return JSON.stringify([course['route_id'], course['course_id'], course['version_id']]);
}

function invalid(): never {
    throw new Error('课程名单响应格式无效');
}
function validatePerson(person: AuditPerson) {
    if (!person || typeof person['account_id'] !== 'string' || !person['account_id'].trim()) invalid();
    for (const key of ['name', 'username'] as const) {
        if (person[key] !== null && typeof person[key] !== 'string') invalid();
    }
    const percent = person['percent'];
    if (percent !== null && (!Number.isFinite(percent) || percent < 0 || percent > 100)) invalid();
    return person['account_id'];
}

// 应学与待核名单必须可用，未绑定版本时其余组可以是 null。
export function parseAudit(data: CourseAudit): AuditSnapshot {
    const groups = data?.['groups'];
    if (!groups || !Array.isArray(groups['expected']) || !Array.isArray(groups['unknown'])) invalid();
    const expected = new Set(groups['expected'].map(validatePerson));
    if (expected.size !== data['expected'] || expected.size !== groups['expected'].length) invalid();
    const states = new Map<string, AuditState>();
    for (const key of ['learning', 'completed', 'not_started', 'unknown', 'history'] as const) {
        const members = groups[key];
        if (members === null) {
            if ((key === 'learning' || key === 'completed') && data[key] !== null) invalid();
            continue;
        }
        if (!Array.isArray(members)) invalid();
        if ((key === 'learning' || key === 'completed') && data[key] !== members.length) invalid();
        for (const person of members) {
            const id = validatePerson(person);
            if (key === 'history') continue;
            if (!expected.has(id) || states.has(id)) invalid();
            states.set(id, key);
        }
    }
    for (const id of expected) if (!states.has(id)) states.set(id, 'unknown');
    return { data, states };
}

// 只请求当前发布的版本和授权院校，拒绝跨版本拼接。
export async function readCourseAudit(
    course: ReleasedCourse,
    school: string,
    signal: AbortSignal,
): Promise<AuditResult> {
    const version = course['version_id'];
    if (!version) return { error: '发布版本暂缺，无法读取核对名单' };
    const query = new URLSearchParams({
        route_id: course['route_id'],
        course_id: course['course_id'],
        version_id: version,
    });
    if (school) query.set('school', school);
    try {
        const response = await readProgress('/api/auth/learning/progress/released-course-audit?' + query, signal);
        if (response.status === 404) return { error: '发布课程版本已变化，请重新读取统计', refreshStats: true };
        if (!response.ok) throw new Error('课程名单读取失败（HTTP ' + response.status + '）');
        const result = parseAudit(await response.json());
        const metrics = { expected: '应学', learning: '学习中', completed: '已结课' };
        const changed = (['expected', 'learning', 'completed'] as const)
            .filter((key) => result.data[key] !== course[key])
            .map(
                (key) =>
                    metrics[key] + '统计 ' + (course[key] ?? '—') + ' 人，名单 ' + (result.data[key] ?? '—') + ' 人',
            );
        if (changed.length) {
            return {
                error: '「' + course.name + '」发布统计与名单人数已变化。' + changed.join('，') + '。',
                refreshStats: true,
                review: result,
            };
        }
        return result;
    } catch (reason) {
        return { error: reason instanceof Error ? reason.message : '课程名单读取失败' };
    }
}
