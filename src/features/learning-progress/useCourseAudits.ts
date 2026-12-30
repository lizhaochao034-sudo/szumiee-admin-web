// 主名单与群体页共享院校及课程版本核对。初读、重试共用同一队列，不逐位学员发请求。
import { useCallback, useEffect, useRef, useState } from 'react';
import { readCourseAudit, releaseKey, type AuditResult } from './courseAudit';
import type { ReleasedCourse } from './useReleasedStats';

type Results = Map<string, AuditResult>;
type Snapshot = { courses: ReleasedCourse[]; school: string; active: boolean; entries: Results; pending: boolean };
const empty: Results = new Map();

// 失败重试保留其他课程的已核对结果。切换路线、院校或版本时整批取消，迟到的结果不能覆盖新范围。
export function useCourseAudits(courses: ReleasedCourse[], school: string, active: boolean) {
    const [current, setCurrent] = useState<Snapshot>();
    const refresh = useRef<(course?: ReleasedCourse) => void>(() => {});
    useEffect(() => {
        const controller = new AbortController();
        const entries: Results = new Map();
        const available = active ? courses.filter((c) => c['version_id']) : [];
        let busy = false;
        function publish() {
            if (!controller.signal.aborted)
                setCurrent({ courses, school, active, entries: new Map(entries), pending: busy });
        }
        async function batch(queue: ReleasedCourse[], retry: boolean) {
            if (busy || controller.signal.aborted) return;
            busy = true;
            if (retry) {
                for (const course of queue) entries.delete(releaseKey(course));
                publish();
            }
            async function work() {
                while (queue.length && !controller.signal.aborted) {
                    const course = queue.shift();
                    if (!course) return;
                    const result = await readCourseAudit(course, school, controller.signal);
                    if (!controller.signal.aborted) entries.set(releaseKey(course), result);
                }
            }
            await Promise.all(Array.from({ length: Math.min(queue.length, 3) }, work));
            busy = false;
            publish();
        }
        refresh.current = (course) => {
            const failed = available.filter((item) => {
                const result = entries.get(releaseKey(item));
                return (!course || item === course) && result && 'error' in result && !result.refreshStats;
            });
            if (failed.length) void batch(failed, true);
        };
        void batch([...available], false);
        return () => controller.abort();
    }, [courses, school, active]);
    const retry = useCallback((course?: ReleasedCourse) => refresh.current(course), []);
    const ready = current?.courses === courses && current.school === school && current.active === active;
    return { entries: ready ? current.entries : empty, pending: !ready || current.pending, retry };
}
