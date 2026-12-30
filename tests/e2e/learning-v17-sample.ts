// 仅供隔离构建复核工作簿与管理员操作。正式入口不导入此样例，不发出任何真实写入。
import type {
    LearningActions,
    ExportAudience,
    ExportData,
    PassRequest,
    PassItem,
} from '../../src/features/learning-progress/insights/learningActions';
import type { StudentDetail } from '../../src/features/learning-progress/model';

import type { LearningFacts } from '../../src/features/learning-progress/insights/courseFacts';

type Recordings = {
    requests: PassRequest[];
    receipts: PassRequest[];
    exports: string[];
    failNext?: boolean;
    timeout?: boolean;
    partial?: boolean;
    pending?: boolean;
};
export const recordings: Recordings = { requests: [], receipts: [], exports: [] };
if (typeof window !== 'undefined') Object.assign(window, { isolatedLearning: recordings });

// 只构造显式的测试账号，不接受非样例数据源。
export function sampleFile(scope: ExportAudience): ExportData {
    return {
        scopeKey: scope.scopeKey,
        members: scope.members.map((student, index) => {
            const detail = student as StudentDetail;
            const keys = scope.courseKeys.get(student.id) ?? [];
            return {
                student,
                courses: keys.map((key, i) => {
                    const course = scope.mode === 'personal' ? detail.courses[i] : undefined;
                    return {
                        key,
                        name: course?.name ?? '测试课程 ' + (i + 1),
                        stage: i < 4 ? '初阶' : '中阶',
                        route: student.route ?? '测试路线',
                        version: 'v1',
                        history: !!course?.archived,
                        expected: student.training === 'active' && !course?.archived,
                        status: i < 2 ? '已结课' : i === 2 ? '待汇报' : i === 3 ? '学习中' : '未开始',
                        tutor: '测试助教',
                        required: course?.required ?? { count: 11, done: i === 3 ? 5 : 0 },
                        report: i === 2 ? '待汇报' : '无需汇报',
                        method: i < 2 ? '管理员通过' : undefined,
                        evidence: index === 0 && i === 0 ? '=1+2' : undefined,
                        tasks: course?.chapters.flatMap((ch) => ch.tasks.map((task) => ({ task, chapter: ch.name }))),
                    };
                }),
            };
        }),
    };
}
function results(request: PassRequest): PassItem[] {
    const partial = recordings.partial;
    recordings.partial = false;
    return request.courses.map((c, i) => ({
        key: c.key,
        success: !(partial && i === 1),
        message: partial && i === 1 ? '处理失败，允许重试' : '已通过（隔离样例）',
    }));
}
export const sampleLearningActions: LearningActions = {
    // 仅测试入口注入，正式项目没有全局样例读取通道。
    facts: (id: string) => {
        if (typeof window === 'undefined') return;
        const source = window as Window & { reviewFacts?: ReadonlyMap<string, LearningFacts> };
        return source.reviewFacts?.get(id);
    },
    exportData: async (scope, signal) => {
        recordings.exports.push(scope.mode);
        await new Promise((resolve) => setTimeout(resolve, 240));
        if (signal.aborted) throw new Error('已取消');
        if (recordings.failNext) {
            recordings.failNext = false;
            throw new Error('隔离测试生成失败');
        }
        return sampleFile(scope);
    },
    directPass: {
        eligible: (_, current) =>
            current.map((record, i) => ({
                record,
                report: i ? '无需汇报' : '待汇报',
                status: i ? '学习中' : '待汇报',
            })),
        async submit(request) {
            recordings.requests.push(request);
            await new Promise((r) => setTimeout(r, 250));
            if (recordings.timeout) {
                recordings.timeout = false;
                throw new Error('隔离超时');
            }
            return results(request);
        },
        async reconcile(request) {
            recordings.receipts.push(request);
            if (recordings.pending) {
                recordings.pending = false;
                return undefined;
            }
            return results(request);
        },
    },
};
