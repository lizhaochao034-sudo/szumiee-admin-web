// 客户端键只用于表单定位和排序。新建记录不携带旧章节或任务的数据库标识。
import type { SharedCourseDetail } from '../learning-data/sharedCourseRepository';
import type { ChapterLibraryMaterial, ChapterReference, TaskRequirement } from '../learning-data/types';
import type { Material, SelectedSource } from './courseDraftMaterialsData';

export type DraftTask = {
    clientKey: string;
    task_id?: string;
    name: string;
    description: string | null;
    no: string;
    requirement: TaskRequirement | null;
    estimated_minutes: number;
    counts_toward_progress: boolean;
    minuteText?: string;
    blankRow?: boolean;
    legacyNoTime?: boolean;
};
export type DraftFile = { key: string; file: File; name: string };
export type DraftChapter = {
    key: string;
    chapter_id?: string;
    name: string;
    no: string;
    description?: string | null;
    reference_links?: ChapterReference[];
    library_materials?: (ChapterLibraryMaterial & SelectedSource)[];
    uploads?: DraftFile[];
    tasks: DraftTask[];
};
export type CourseDraft = {
    name: string;
    // 当前接口不读写汇报要求。两项选择仅暂存在当前编辑器，可单独撤销。
    reportTrial?: 'required' | 'none';
    level: string | null;
    description: string;
    material_notes: string;
    chapters: DraftChapter[];
    materials: Material[];
    uploads: DraftFile[];
};

// 为未落库章节分配只在当前编辑器内使用的标识。
export const blankChapter = (): DraftChapter => ({
    key: crypto.randomUUID(),
    name: '',
    no: '',
    description: null,
    tasks: [],
});

// 新行默认为必做，未填写的空白行不写入草稿。
export function newTask(name = '', no = ''): DraftTask {
    return {
        clientKey: crypto.randomUUID(),
        no,
        name,
        description: null,
        estimated_minutes: 0,
        counts_toward_progress: true,
        requirement: 'required',
        blankRow: !name,
    };
}

// 将共享详情转换为表单行，保留已有章节和任务标识。
export function courseDraft(source?: SharedCourseDetail, level = '初阶'): CourseDraft {
    return {
        name: source?.name ?? '',
        description: source?.description ?? '',
        level: source ? (source.level ?? null) : level,
        material_notes: source?.material_notes ?? '',
        materials: source?.materials ?? [],
        uploads: [],
        chapters: (source?.chapters ?? []).map((ch) => ({
            ...ch,
            key: ch.chapter_id,
            tasks: ch.tasks.map((t) => ({
                ...t,
                clientKey: t.task_id,
                requirement: t.requirement ?? null,
                estimated_minutes: t.estimated_minutes || 0,
                legacyNoTime: !t.estimated_minutes,
            })),
        })),
    };
}

// 只有完全未填写的新增行可在提交时略过。
export function emptyTask(t: DraftTask) {
    return (
        !!t.blankRow &&
        !t.name.trim() &&
        !t.description?.trim() &&
        !t.minuteText?.trim() &&
        !t.estimated_minutes &&
        t.requirement === 'required'
    );
}

// 保留历史空时长，新录入的时长限定为 1 至 1440 分钟。
export function invalidTime(t: DraftTask) {
    if (emptyTask(t)) return false;
    if (t.legacyNoTime && t.minuteText === undefined) return false;
    const raw = t.minuteText ?? String(t.estimated_minutes);
    return !/^[1-9]\d{0,3}$/.test(raw) || Number(raw) > 1440;
}

// 统计各章任务行数，供表格摘要和数量校验使用。
export function countTasks(chapters: DraftChapter[]) {
    return chapters.reduce((sum, c) => sum + c.tasks.length, 0);
}

// 按课程、章节、任务顺序返回首个错误及其所属章节。
export function validateDraft(draft: CourseDraft) {
    if (!draft.name.trim()) return { message: '请填写课程名称' };
    if ([...draft.name.trim()].length > 120) return { message: '课程名称不能超过 120 字。' };
    for (const [i, ch] of draft.chapters.entries()) {
        if (!ch.name.trim()) return { message: '请填写章节名称', key: ch.key };
        const bad = ch.tasks.findIndex((t) => !emptyTask(t) && (!t.name.trim() || invalidTime(t)));
        if (bad >= 0)
            return {
                message: '请检查「' + (ch.name || '第 ' + (i + 1) + ' 章') + '」第 ' + (bad + 1) + ' 项任务',
                key: ch.key,
            };
        if (ch.tasks.length > 200) return { message: '每章最多 200 项任务。', key: ch.key };
    }
    if (!draft.chapters.length) return { message: '请至少新增一个章节' };
    if (draft.chapters.length > 100 || countTasks(draft.chapters) > 1000)
        return { message: '每门课程最多 100 章、1000 项任务。' };
}

// 按当前行序构造整课请求，剔除仅用于交互的字段。
export function draftPayload(draft: CourseDraft) {
    if (draft.reportTrial) throw new Error('汇报要求仅供试填，请撤销试填后再保存其他内容。');
    return {
        name: draft.name.trim(),
        level: draft.level,
        description: draft.description.trim() || null,
        material_notes: draft.material_notes.trim() || null,
        materials: draft.materials.map(({ name, oss_key, url, library_file_id, library_content_version }) => ({
            name,
            oss_key,
            url,
            library_file_id,
            library_content_version,
        })),
        chapters: draft.chapters.map((ch) => ({
            chapter_id: ch.chapter_id,
            name: ch.name.trim(),
            description: ch.description?.trim() || null,
            reference_links: ch.reference_links?.map(({ name, url, description }) => ({
                name,
                url,
                description: description ?? '',
            })),
            library_materials: ch.library_materials?.map(({ library_file_id, library_content_version }) => ({
                library_file_id,
                library_content_version,
            })),
            tasks: ch.tasks
                .filter((t) => !emptyTask(t))
                .map((t) => ({
                    task_id: t.task_id,
                    name: t.name.trim(),
                    description: t.description?.trim() || null,
                    requirement: t.requirement,
                    estimated_minutes: t.estimated_minutes || null,
                    counts_toward_progress: t.counts_toward_progress,
                })),
        })),
    };
}
// 按屏幕上的行和原始输入判断是否有未保存的修改。忽略下载元数据和空数组的表示差异，
// 保留本地行标识、顺序、空白新行和未校验的分钟文本，避免撤销资料关联后误判或丢弃半填内容。
export function courseEditKey(value: CourseDraft) {
    const uploads = (items?: DraftFile[]) => (items ?? []).map((entry) => [entry.key, entry.name]);
    return JSON.stringify([
        value.name,
        value.level,
        value.reportTrial,
        value.description,
        value.material_notes,
        value.materials.map((item) => [
            item.name,
            item.url,
            item.oss_key,
            item.library_file_id,
            item.library_content_version,
        ]),
        uploads(value.uploads),
        value.chapters.map((chapter) => [
            chapter.key,
            chapter.name,
            chapter.description ?? '',
            (chapter.reference_links ?? []).map((link) => [link.name, link.url, link.description ?? '']),
            (chapter.library_materials ?? []).map((file) => [file.library_file_id, file.library_content_version]),
            uploads(chapter.uploads),
            chapter.tasks.map((task) => [
                task.clientKey,
                task.name,
                task.description ?? '',
                task.minuteText ?? String(task.estimated_minutes || ''),
                task.requirement,
                task.counts_toward_progress,
            ]),
        ]),
    ]);
}

// 请求中断后比较已提交正文。新增项的服务端标识和序号不参与内容比较。
export function contentKey(payload: ReturnType<typeof draftPayload>) {
    return JSON.stringify([
        payload.name,
        payload.description,
        payload.level,
        payload.material_notes,
        payload.materials.map((m) => [m.name, m.oss_key, m.url, m.library_file_id, m.library_content_version]),
        payload.chapters.map((ch) => [
            ch.name,
            ch.description,
            ch.reference_links?.map((m) => [m.name, m.url, m.description]) ?? [],
            ch.library_materials?.map((m) => [m.library_file_id, m.library_content_version]) ?? [],
            ch.tasks.map((t) => [t.name, t.description, t.estimated_minutes, t.requirement, t.counts_toward_progress]),
        ]),
    ]);
}
