// 管理员结课复核模型，仅允许适配层明确返回的本阶段、当前路线报名版本。
import type { StudentDetail } from '../model';
import type { DirectPass, PassCourse, PassRequest, PassItem } from './learningActions';
import type { ProfileScope } from './profileModel';

// 版本、授权及身份任一缺失，均不能用学员姓名或课程标题补足。
export function passCandidates(student: StudentDetail, scope: ProfileScope, action?: DirectPass) {
    if (
        !action ||
        student['training'] !== 'active' ||
        !student['routeId'] ||
        !student['routePublished'] ||
        !student['stage']
    )
        return [];
    const current = scope['current'].filter(
        (r) =>
            r['stage'] === student['stage'] &&
            r['course']?.['versionId'] &&
            !r['history'] &&
            !r['course']?.['archived'] &&
            r['course']?.['state'] !== 'completed' &&
            r['course']?.['state'] !== 'missing',
    );
    const available = new Map(current.map((r) => [r['key'], r]));
    const seen = new Set<string>();
    return action.eligible(student, current).filter((candidate) => {
        const item = candidate['record'];
        if (
            available.get(item.key) !== item ||
            seen.has(item.key) ||
            candidate['status'] === '已结课' ||
            candidate['status'] === '待核对'
        )
            return false;
        seen.add(item.key);
        return true;
    });
}

// 复核后按每门课固定版本打包一次。失败项重试使用更小的明确对象集合。
export function passRequest(
    student: StudentDetail,
    mode: PassRequest['mode'],
    courses: PassCourse[],
    evidence: string,
): PassRequest {
    if (!student['routeId'] || !student['stage'] || !courses.length || (mode === 'course' && courses.length !== 1))
        throw new Error('当前学员或课程范围已变化，请重新选择');
    return {
        studentId: student['id'],
        routeId: student['routeId'],
        stage: student['stage'],
        mode,
        requestId: crypto.randomUUID(),
        evidence: evidence.trim() || undefined,
        courses: courses.map(({ record }) => {
            const course = record.course;
            if (!course?.versionId || record.stage !== student['stage'] || !student['courses'].includes(course))
                throw new Error('课程版本已变化，请重新核对');
            return { key: record.key, id: course.id, versionId: course.versionId };
        }),
    };
}

// 缺失、重复或不在原申请内的状态均需重新核对，不能在界面推定成功。
export function checkReceipts(request: PassRequest, items?: PassItem[]) {
    if (!Array.isArray(items) || items.length !== request['courses'].length) return false;
    const expected = new Set(request['courses'].map((c) => c.key));
    return items.every(
        (i) => i && expected.delete(i['key']) && typeof i['success'] === 'boolean' && typeof i['message'] === 'string',
    );
}
