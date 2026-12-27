// 大作业的暂存、沿用与提交，按回执逐项确认已写入内容。
import {
    AssignmentRequestError,
    assignmentFileLimits,
    readAssignmentCopy,
    readAssignments,
    saveAssignment,
    matchesSave,
    type Assignment,
    type SaveInput,
} from './sharedAssignmentApi';
import { checkPdf } from './courseUploads';

export type JobDraft = SaveInput & { key: string; current?: Assignment };

// 将已有作业或空白作业转换为可编辑副本。
export function jobDraft(current?: Assignment): JobDraft {
    return {
        current,
        key: current?.assignment_id ?? crypto.randomUUID(),
        name: current?.name ?? '',
        description: current?.description ?? '',
        attachments: [],
        removedIds: [],
    };
}
export const extensions = '.pdf,.docx,.xlsx,.pptx,.txt,.csv,.md,.zip,.7z,.png,.jpg,.jpeg,.webp';

// 检查配套资料的扩展名和单文件大小。
export function jobFileError(files: File[]) {
    for (const file of files) {
        if (!file.size || file.size > assignmentFileLimits.bytes)
            return '「' + file.name + '」必须为非空文件，且不得超过 10 MiB。';
        if (!extensions.split(',').some((suffix) => file.name.toLowerCase().endsWith(suffix)))
            return '「' + file.name + '」文件格式不受支持。';
    }
    return '';
}

// 比较文本、待上传文件及待移除引用，避免重复提交。
export function sameJob(a: JobDraft, b: JobDraft) {
    return (
        a.name === b.name &&
        a.description === b.description &&
        a.requirement === b.requirement &&
        a.removedIds.length === b.removedIds.length &&
        a.removedIds.every((id) => b.removedIds.includes(id)) &&
        a.attachments.length === b.attachments.length &&
        a.attachments.every((f, i) => b.attachments[i] === f)
    );
}

// 核对并下载来源文件，以新建作业的形式交给目标课程。
export async function copyAssignmentDrafts(courseId: string, signal: AbortSignal) {
    const loaded = await readAssignments(courseId, signal);
    const jobs: JobDraft[] = [];
    for (const item of loaded.items) {
        if (!item.requirement_pdf || item.attachments.length > assignmentFileLimits.attachments)
            throw Error('来源作业缺少要求 PDF 或附件超限，无法沿用。');
        const requirement = await readAssignmentCopy(item, item.requirement_pdf, signal);
        const error = await checkPdf(requirement);
        if (error) throw Error(error);
        const attachments = [];
        for (const file of item.attachments) attachments.push(await readAssignmentCopy(item, file, signal));
        jobs.push({ ...jobDraft(), name: item.name, description: item.description ?? '', requirement, attachments });
    }
    return jobs;
}
// 作业接口独立提交。部分成功时只重试剩余项，响应不明确时回读多字段核对，不盲重发。
export function assignmentWriter() {
    let uncertain: { draft: JobDraft; known: Set<string> } | undefined;
    return async (id: string, jobs: JobDraft[], done: (row: JobDraft) => void) => {
        if (!jobs.length) return;
        const data = await readAssignments(id, new AbortController().signal);
        if (!data.can_write) throw Error('当前课程的大作业没有写入权限。');
        const known = new Set(data.items.map((item) => item.assignment_id));
        if (uncertain) {
            const { draft, known: before } = uncertain;
            const matches = data.items.filter(
                (item) =>
                    (draft.current || !before.has(item.assignment_id)) && matchesSave(item, id, draft, draft.current),
            );
            if (matches.length !== 1 || !jobs.includes(draft))
                throw Error('上次作业保存结果不明，请重新打开课程核对，未重复提交。');
            done(draft);
            jobs = jobs.filter((row) => row !== draft);
            uncertain = undefined;
        }
        for (const draft of jobs) {
            if (
                draft.current &&
                !data.items.some(
                    (row) =>
                        row.assignment_id === draft.current?.assignment_id && row.revision === draft.current.revision,
                )
            )
                throw Error('大作业已变化，请重新打开课程核对。');
            try {
                const saved = await saveAssignment(id, draft, draft.current);
                known.add(saved.assignment_id);
                done(draft);
            } catch (e) {
                if (e instanceof AssignmentRequestError && e.status === 0) uncertain = { draft, known };
                throw e;
            }
        }
    };
}
