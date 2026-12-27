// 课程目录缺少等级和任务数。按当前可见课程补读详情，离开视图时取消，不把缺失值当作零。
import { useEffect, useState } from 'react';
import { sharedLearningRepository } from './sharedCourseRepository';

type Facts = { level?: string | null; chapters: number; tasks: number; name: string };
type Result = Record<string, Facts | undefined>;

// 目录只保留统计信息，课程编辑仍需单独回读完整正文和并发标识。
export function useCourseFacts(ids: string[], revision = '') {
    const key = JSON.stringify([...new Set(ids)].sort());
    const [retry, setRetry] = useState(0);
    const request = JSON.stringify([key, revision, retry]);
    const [data, setData] = useState<{ request: string; items: Result; error: boolean }>();
    useEffect(() => {
        const controller = new AbortController();
        const queue = JSON.parse(key) as string[];
        const items: Result = {};
        let error = false;
        async function read() {
            while (!controller.signal.aborted) {
                const id = queue.shift();
                if (!id) return;
                try {
                    const value = await sharedLearningRepository.getCourse(id, controller.signal);
                    if (value.course_id !== id || !Array.isArray(value.chapters)) throw Error();
                    items[id] = {
                        name: value.name,
                        level: value.level,
                        chapters: value.chapters.length,
                        tasks: value.chapters.reduce((total, chapter) => total + chapter.tasks.length, 0),
                    };
                } catch {
                    error = true;
                }
            }
        }
        void Promise.all(Array.from({ length: Math.min(4, queue.length) }, read)).then(() => {
            if (!controller.signal.aborted) setData({ request, items, error });
        });
        return () => controller.abort();
    }, [key, request]);
    const result = data?.request === request ? data : undefined;
    return {
        items: result?.items ?? {},
        pending: !result && ids.length > 0,
        error: result?.error,
        retry: () => setRetry((n) => n + 1),
    };
}
