// “保存课程”只备好这门课。写路线草稿及发布路线由各自的入口触发。
import { courseUploads } from './courseUploads';
import {
    courseCreation,
    sharedCourseLevels,
    sharedCoursePeriod,
    sharedLearningRepository,
    type SharedCourseDetail,
} from '../learning-data/sharedCourseRepository';
import {
    saveCourseDraft,
    publishDraftVersion,
    listCourseVersions,
    type Version,
} from '../learning-data/sharedCourseVersions';
import { contentKey, courseDraft, draftPayload, emptyTask, type CourseDraft } from './courseDraftRows';
export type Origin = {
    routeId: string;
    stageId: string;
    level: (typeof sharedCourseLevels)[number];
    publish: (course: SharedCourseDetail, version: Version) => void;
};

const conflict = '服务端课程已变化，当前输入已保留。请重新打开课程核对，未覆盖他人的修改。';

// 读取当前草稿及其并发校验标记。
export async function readCourse(id: string, signal: AbortSignal) {
    const item = await sharedLearningRepository.getCourse(id, signal);
    if (
        item.course_id !== id ||
        !Array.isArray(item.chapters) ||
        !Array.isArray(item.materials) ||
        item.chapters.some((row) => !Array.isArray(row.tasks))
    )
        throw Error('课程内容不完整，请重新读取。');
    return item;
}
function ensureResult(value: Version, id: string, revision: string) {
    if (
        !value.version_id ||
        (value.course_id && value.course_id !== id) ||
        value.draft_revision !== revision ||
        !Number.isSafeInteger(value.version_number) ||
        value.version_number < 1 ||
        (value.status && value.status !== 'published')
    )
        throw Error('课程可用状态未确认。');
    return value;
}
function snapshotKey(row: SharedCourseDetail) {
    return contentKey(draftPayload(courseDraft(row)));
}

// 新课第一次变为可用时，服务端会修改状态和更新时间，并重算并发凭据。
// 只认同一门课的同一份有序正文，章节和任务的标识也必须一致。
function activation(before: SharedCourseDetail, after: SharedCourseDetail) {
    return (
        before.status === 'draft' &&
        after.status === 'active' &&
        before.course_id === after.course_id &&
        snapshotKey(before) === snapshotKey(after) &&
        before.chapters.every(
            (chapter, i) =>
                chapter.chapter_id === after.chapters[i].chapter_id &&
                chapter.tasks.every((task, j) => task.task_id === after.chapters[i].tasks[j].task_id),
        )
    );
}

// 每个编辑会话单独记录已确认的写入。响应丢失先回读，避免重复创建、覆盖并发修改或再次生成相同内容。
export function createCourseSaver(adminId: string, initial?: SharedCourseDetail, origin?: Origin) {
    const creation = courseCreation(adminId, origin?.routeId);
    const files = courseUploads();
    let current = initial;
    let sent: { key: string; revision: string; rows: CourseDraft['chapters'] } | undefined;
    // 正文已写入、后续步骤中断时，按这次提交的本地标识保留服务端分配的 ID。
    const chapterIds = new Map<string, string>();
    const taskIds = new Map<string, string>();
    function remember(result: SharedCourseDetail, rows: CourseDraft['chapters']) {
        rows.forEach((chapter, i) => {
            const saved = result.chapters[i];
            if (!saved?.chapter_id || (chapter.chapter_id && chapter.chapter_id !== saved.chapter_id))
                throw Error(conflict);
            chapterIds.set(chapter.key, saved.chapter_id);
            chapter.tasks
                .filter((t) => !emptyTask(t))
                .forEach((task, j) => {
                    const id = saved.tasks[j]?.task_id;
                    if (!id || (task.task_id && task.task_id !== id)) throw Error(conflict);
                    taskIds.set(task.clientKey, id);
                });
        });
    }
    let pending = false;
    let completed: Version | undefined;
    const signal = new AbortController().signal;
    async function prepare(draft: CourseDraft) {
        // 旧接口缺少章节资料字段时，先拦住新关联，防止上传文件后无法保存或悄悄丢失。
        for (const ch of draft.chapters) {
            if (!ch.chapter_id || (!ch.uploads?.length && !ch.library_materials?.length)) continue;
            const previous = current?.chapters.find((row) => row.chapter_id === ch.chapter_id);
            if (previous && !Array.isArray(previous.library_materials))
                throw Error('当前服务暂不支持保存章节资料关联。请移除新增文件后保存其他修改。');
        }
        const resolved = await files.resolve(draft);
        if (!current) {
            const level = sharedCourseLevels.find((v) => v === draft.level);
            if (!level) throw Error('请选择课程等级。');
            current = await creation.create(
                {
                    require_course_version: true,
                    name: draft.name.trim(),
                    description: draft.description.trim() || null,
                    level,
                    period: sharedCoursePeriod,
                    chapters: [],
                },
                origin?.stageId,
            );
        }
        const id = current.course_id;
        if (sent || !current.draft_revision || pending) {
            const server = await readCourse(id, signal);
            if (!server.draft_revision) throw Error('未取得课程保存凭据，请重新打开课程。');
            if (!current.draft_revision && server.updated_at !== current.updated_at) throw Error(conflict);
            if (sent && server.draft_revision !== sent.revision) {
                if (snapshotKey(server) !== sent.key) throw Error(conflict);
                remember(server, sent.rows);
                completed = undefined;
                pending = true;
            } else if (current.draft_revision && server.draft_revision !== current.draft_revision) {
                if (!pending || !activation(current, server)) throw Error(conflict);
                const match = (await listCourseVersions(id, signal)).find(
                    (item) => item.draft_revision === server.draft_revision,
                );
                if (!match) throw Error(conflict);
                completed = ensureResult(match, id, server.draft_revision);
            }
            current = server;
            sent = undefined;
        }
        const revision = current.draft_revision;
        if (!revision) throw Error('暂时无法保存，缺少课程保存凭据。');
        const originals = new Map(current.chapters.map((ch) => [ch.chapter_id, ch]));
        const rows = resolved.chapters.map((ch) => {
            const chapter_id = ch.chapter_id ?? chapterIds.get(ch.key);
            const previous = chapter_id ? originals.get(chapter_id) : undefined;
            return {
                ...ch,
                chapter_id,
                // 省略旧接口未提供的空关联，显式清空原有文件时仍发送空数组。
                library_materials:
                    previous && !previous.library_materials && !ch.library_materials?.length
                        ? undefined
                        : ch.library_materials,
                tasks: ch.tasks.map((t) => ({ ...t, task_id: t.task_id ?? taskIds.get(t.clientKey) })),
            };
        });
        const body = draftPayload({ ...resolved, chapters: rows });
        const key = contentKey(body);
        if (snapshotKey(current) !== key) {
            sent = { key, revision, rows };
            const saved = await saveCourseDraft(id, revision, body);
            if (!Array.isArray(saved.chapters) || !Array.isArray(saved.materials) || snapshotKey(saved) !== key)
                throw Error('课程保存结果与提交内容不一致，请核对后重试。');
            remember(saved, rows);
            current = saved;
            sent = undefined;
            completed = undefined;
            pending = false;
        } else if (!completed) {
            // 仅修改大作业、恢复上次未完成的保存，或回执不明确时复用已备好的正文。
            const versions = await listCourseVersions(id, signal);
            const match = versions.find((v) => v.draft_revision === revision);
            if (match) completed = ensureResult(match, id, revision);
        }
        if (!completed) {
            const next = current.draft_revision;
            if (!next) throw Error('暂时无法确认课程保存结果。');
            pending = true;
            try {
                const result = await publishDraftVersion(id, next, null);
                if (result.draft_revision !== next && current.status === 'draft') {
                    const activated = await readCourse(id, signal);
                    if (!activated.draft_revision || !activation(current, activated)) throw Error(conflict);
                    completed = ensureResult(result, id, activated.draft_revision);
                    current = activated;
                } else completed = ensureResult(result, id, next);
                pending = false;
            } catch (error) {
                throw Error(
                    '课程内容已保存，尚未确认可用。请重试保存课程。' + (error instanceof Error ? error.message : ''),
                );
            }
        }
        pending = false;
        return { course: current, version: completed };
    }
    return {
        prepare,
        finish: () => {
            if (!initial || origin) creation.finish();
        },
        current: () => current,
        filesStored: files.stored,
        partial: () => !!current && (current !== initial || pending || !!sent),
    };
}
