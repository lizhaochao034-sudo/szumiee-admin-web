// 按当前路线发布版本组织个人课程。课程同名不互认，缺版本记录独立可查。
import type { CourseProgress, StudentDetail, ProgressCount, LearningEvent } from '../model';
import { courseKey, courseLabels } from '../model';
import type { ReleasedCourse } from '../useReleasedStats';
import { releaseKey } from '../courseAudit';
import { matchingFacts, courseFacts, type CourseFacts, type FactLookup } from './courseFacts';

export type StudyRecord = {
    key: string;
    name: string;
    stage: string;
    course?: CourseProgress;
    number: number;
    history: boolean;
    status: string;
    note?: string;
    facts?: CourseFacts;
};
export type ProfileStage = { name: string; items: StudyRecord[]; progress?: ProgressCount; history: boolean };

function progress(items: StudyRecord[]): ProgressCount | undefined {
    if (!items.length || items.some((item) => !item['course'] || item['course']['state'] === 'missing')) return;
    return { done: items.filter((item) => item['course']?.['state'] === 'completed').length, count: items.length };
}

// 不对未绑定的课程猜测开放状态，也不把没有记录的学员当作已报名。
export function profileScope(student: StudentDetail, published: ReleasedCourse[], lookup?: FactLookup) {
    const evidence = matchingFacts(student, lookup);
    const route = published.filter((c) => student['routeId'] === c['route_id'] && student['routePublished'] === true);
    const sections = new Map<string, StudyRecord[]>();
    const joined = new Set<CourseProgress>();
    for (const release of route) {
        const stage = release['stage'];
        const items = sections.get(stage) ?? [];
        const matches = student['courses'].filter(
            (c) =>
                !!release['version_id'] &&
                !c['archived'] &&
                c['id'] === release['course_id'] &&
                c['versionId'] === release['version_id'],
        );
        const course = matches.length === 1 ? matches[0] : undefined;
        if (course) joined.add(course);
        const extra = courseFacts(evidence, release);
        // 同一版本上，新模型不能覆盖与服务端记录相矛盾的结课状态或必做分数。
        const consistent =
            course &&
            extra &&
            (course['state'] === 'completed') === (extra.status === '已结课') &&
            (!extra.required ||
                !course['required'] ||
                (extra.required['count'] === course['required']['count'] &&
                    extra.required['done'] === course['required']['done']));
        const facts = consistent ? extra : undefined;
        items.push({
            key: releaseKey(release),
            name: release['name'],
            stage,
            number: items.length + 1,
            history: false,
            course,
            facts,
            status: facts
                ? facts.status === '已结课'
                    ? '已完成'
                    : facts.status
                : course
                  ? courseLabels[course['state']]
                  : '待核对',
            note: course
                ? undefined
                : release['version_id']
                  ? '暂无此发布版本的个人记录，课程开放状态待核对。'
                  : '缺少课程发布版本，暂无法核对个人进度。',
        });
        sections.set(stage, items);
    }
    const stages: ProfileStage[] = [...sections].map(([name, items]) => ({
        name,
        items,
        history: false,
        progress: progress(items),
    }));
    const current = stages.flatMap((stage) => stage.items);
    const extra = student['courses'].filter((c) => !joined.has(c));
    if (extra.length) {
        const name = '历史与待核记录';
        const items = extra.map((course, i): StudyRecord => ({
            course,
            stage: name,
            name: course['name'],
            number: i + 1,
            key: JSON.stringify([courseKey(course), course['versionId'], i]),
            history: true,
            status: courseLabels[course['state']],
            note: course['archived']
                ? '历史留档'
                : !course['versionId']
                  ? '未绑定版本，归属待核对'
                  : !route.length
                    ? '路线或发布数据待核对'
                    : '与当前发布版本未匹配，保留原记录',
        }));
        stages.push({ name, items, history: true });
    }
    const focus = current.find((r) => r.course?.state === 'learning');
    return {
        stages,
        current,
        focus,
        evidence,
        overall: student['training'] === 'active' ? progress(current) : undefined,
    };
}

export type ProfileScope = ReturnType<typeof profileScope>;

// 按真实时间降序排列。时间不可解析时，保留服务返回的相对顺序并置于末尾。
export function newestEvents(events: LearningEvent[]) {
    const sortTime = (event: LearningEvent) =>
        Number.isFinite(Date.parse(event['at'])) ? Date.parse(event['at']) : -Infinity;
    return [...events].sort((a, b) => sortTime(b) - sortTime(a));
}

// 只由已知必做分母计算百分比，独立于课程状态与任务总进度。
export function progressText(count?: ProgressCount) {
    if (!count?.['count']) return '—';
    return count['done'] + '/' + count['count'] + '（' + Math.round((count['done'] * 100) / count['count']) + '%）';
}
