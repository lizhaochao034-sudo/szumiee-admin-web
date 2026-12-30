// 按发布快照读取课程统计，并隔离迟到响应。
import { useEffect, useState } from 'react';
import { readProgress } from './progressApi';

export type ReleasedCourse = {
    route_id: string;
    route_name: string;
    stage: string;
    course_id: string;
    version_id: string | null;
    name: string;
    expected: number;
    learning: number | null;
    completed: number | null;
    completion_percent: number | null;
};

export type ReleasedStats = { learning: number | null; courses: ReleasedCourse[] };

// 校验身份键与可空的汇总值，禁止将格式异常当作零人。
function validCourse(item: ReleasedCourse) {
    if (
        !item ||
        ![item.route_id, item.course_id, item.name, item.stage, item.route_name].every(
            (value) => typeof value === 'string' && value.trim(),
        )
    )
        return false;
    const percentage = item.completion_percent;
    return (
        (item.version_id === null || (typeof item.version_id === 'string' && !!item.version_id.trim())) &&
        Number.isSafeInteger(item.expected) &&
        item.expected >= 0 &&
        (item.learning ?? 0) + (item.completed ?? 0) <= item.expected &&
        [item.learning, item.completed].every(
            (n) => n === null || (Number.isSafeInteger(n) && n >= 0 && n <= item.expected),
        ) &&
        (percentage === null || (Number.isFinite(percentage) && percentage >= 0 && percentage <= 100))
    );
}

// 以独立院校参数读取发布快照统计，并隔离迟到请求。
export function useReleasedStats(route: string, school: string, enabled: boolean, attempt: number) {
    const key = JSON.stringify([route, school, enabled, attempt]);
    const [result, setResult] = useState<{ key: string; data?: ReleasedStats; error?: string }>();
    useEffect(() => {
        if (!enabled) return;
        const controller = new AbortController();
        const query = new URLSearchParams();
        if (route) query.set('route_id', route);
        if (school) query.set('school', school);
        void (async () => {
            const response = await readProgress(
                '/api/auth/learning/progress/released-course-stats' + (query.size ? '?' + query : ''),
                controller.signal,
            );
            if (!response.ok) throw new Error('发布课程统计读取失败（HTTP ' + response.status + '）');
            const data: ReleasedStats = await response.json();
            if (
                !Array.isArray(data?.courses) ||
                data.courses.some((c) => !validCourse(c)) ||
                new Set(data.courses.map((c) => JSON.stringify([c.route_id, c.course_id, c.version_id]))).size !==
                    data.courses.length
            ) {
                throw new Error('发布课程统计响应格式无效');
            }
            if (!controller.signal.aborted) setResult({ key, data });
        })().catch((error: Error) => {
            if (!controller.signal.aborted) setResult({ key, error: error.message });
        });
        return () => controller.abort();
    }, [enabled, key, route, school]);
    return result?.key === key ? result : undefined;
}
