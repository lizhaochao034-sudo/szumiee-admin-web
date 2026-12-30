// 统一管理正式名单的路由、课程核对和按页选择。阶段选择只改变卡片预览。
import { useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useViewMemory } from '../../../shared/adminViewSession';
import { listSharedProgressRoster } from '../progressApi';
import { useReleasedStats, type ReleasedCourse } from '../useReleasedStats';
import { useCourseAudits } from '../useCourseAudits';
import { fieldKeys } from '../roster/filters';
import type { StudentRosterRow } from '../model';
import {
    allRoutes,
    enrichStudent,
    getRoutes,
    inScope,
    listFilters,
    filterRoster,
    pageSize,
    memberSummary,
    type InsightRow,
} from './rosterModel';

import { auditKeys } from './exportScope';
import { groupKeys } from './groupModel';
import { LearningActionContext } from './learningActions';
const noStudents: StudentRosterRow[] = [];
const noCourses: ReleasedCourse[] = [];
type View = { key: string; selected: string[]; expanded: string[] };
type Load = { rows: StudentRosterRow[] } | { denied: boolean };
type Change = Record<string, string | string[]>;

// 只有已分配、在授权范围内的学生才可选。退出记录另由预览窗口核对范围。
export function selectable(row: InsightRow) {
    const person = row['student'];
    return (
        !!person['routeId'] &&
        person['routePublished'] === true &&
        (person['training'] === 'active' || person['training'] === 'withdrawn')
    );
}

// 跨页面保留原查询，不把账号勾选和展开状态写入 URL 或本地磁盘。
export function useInsights(path: string) {
    const { facts } = useContext(LearningActionContext);
    const [params, setParams] = useSearchParams();
    const [load, setLoad] = useState<Load>();
    const [attempt, reload] = useState(0);
    const [statsAttempt, retry] = useState(0);
    const { initial, remember } = useViewMemory<View>('learning-insights');
    const [view, setView] = useState<View>(initial ?? { key: '', selected: [], expanded: [] });
    const { initial: previousRoute, remember: rememberRoute } = useViewMemory<string>('learning-route');
    const group = params.get('view') === 'group';
    const wantedStage = params.get('previewStage') || '初阶';
    const include = params.get('include') === '1';
    const school = params.get('statsSchool') ?? '';
    const query = params.get('q') ?? '';
    useEffect(() => {
        const controller = new AbortController();
        void listSharedProgressRoster(controller.signal).then(
            (rows) => {
                if (!controller.signal.aborted) setLoad({ rows });
            },
            (error: unknown) => {
                if (!controller.signal.aborted) setLoad({ denied: error instanceof Response && error.status === 403 });
            },
        );
        return () => controller.abort();
    }, [attempt]);
    const loaded = !!load && 'rows' in load;
    const rows = loaded ? load.rows : noStudents;
    const routes = useMemo(() => getRoutes(rows), [rows]);
    const wanted = params.get('route') ?? previousRoute;
    const match = routes.find((item) => item.id === wanted);
    const route = wanted === allRoutes ? undefined : (match ?? routes.find((item) => item.published) ?? routes[0]);
    const routeId = route?.id ?? '';
    const summary = useMemo(() => memberSummary(rows, facts), [rows, facts]);
    const schools = useMemo(() => [...new Set(rows.map((row) => row.school).filter((s): s is string => !!s))], [rows]);
    const stats = useReleasedStats(routeId, school, loaded, statsAttempt + attempt);
    const courses = useMemo(() => {
        const items = stats?.data?.courses;
        if (!items) return noCourses;
        return routeId ? items.filter((c) => c.route_id === routeId) : items;
    }, [stats, routeId]);
    const previewStage =
        ['初阶', '中阶'].includes(wantedStage) || courses.some((c) => c.stage === wantedStage) ? wantedStage : '初阶';
    const invalidRoute = !!(loaded && wanted && wanted !== allRoutes && !match);
    const audit = useCourseAudits(courses, school, !!routeId || wanted === allRoutes || group);
    const scoped = useMemo(
        () => rows.filter((row) => inScope(row, routeId, school, include)),
        [rows, routeId, school, include],
    );
    const enriched = useMemo(
        () => scoped.map((row) => enrichStudent(row, courses, audit.entries, facts)),
        [scoped, courses, audit.entries, facts],
    );
    const filters = useMemo(() => listFilters(params), [params]);
    const visible = useMemo(() => filterRoster(enriched, query, filters), [enriched, query, filters]);
    const pageCount = Math.max(1, Math.ceil(visible.length / pageSize));
    const wantedPage = Number(params.get('rosterPage'));
    const page = Number.isSafeInteger(wantedPage) ? Math.min(Math.max(1, wantedPage), pageCount) : 1;
    const start = (page - 1) * pageSize;
    const current = visible.slice(start, start + pageSize);
    const courseKeys = useMemo(() => auditKeys(courses, audit.entries, scoped), [audit.entries, courses, scoped]);
    const eligible = current
        .filter((row) => selectable(row) && courseKeys.has(row.student.id))
        .map((row) => row.student.id);
    const viewKey = JSON.stringify([routeId, school, include, query, filters, page]);
    const selected = view.key === viewKey ? view.selected.filter((id) => eligible.includes(id)) : [];
    const expanded = view.key === viewKey ? view.expanded : [];
    const ready = loaded && !!stats && !audit.pending;
    useLayoutEffect(() => {
        if (!loaded) return;
        if (routeId || wanted === allRoutes) rememberRoute(routeId || allRoutes);
        if (ready) remember(view.key === viewKey ? view : { key: viewKey, selected: [], expanded: [] });
    }, [loaded, ready, view, viewKey, routeId, wanted, rememberRoute, remember]);
    function update(values: Change, reset = true) {
        setParams(
            (current) => {
                const next = new URLSearchParams(current);
                if (reset) next.delete('rosterPage');
                if ('route' in values || 'statsSchool' in values) for (const key of groupKeys) next.delete(key);
                for (const [key, value] of Object.entries(values)) {
                    next.delete(key);
                    for (const item of Array.isArray(value) ? value : [value]) if (item) next.append(key, item);
                }
                return next;
            },
            { replace: true },
        );
        if (reset || 'rosterPage' in values) setView({ key: '', selected: [], expanded: [] });
    }
    function clear() {
        update(Object.fromEntries(['q', 'include', ...fieldKeys].map((key) => [key, ''])));
    }
    function changeGroup(next: boolean) {
        const search = new URLSearchParams(params);
        if (next) search.set('view', 'group');
        else {
            search.delete('view');
            for (const key of groupKeys) search.delete(key);
        }
        setParams(search);
    }
    function toggle(id: string) {
        const next = expanded.includes(id) ? expanded.filter((value) => value !== id) : [...expanded, id];
        setView({ key: viewKey, selected, expanded: next });
    }
    function select(ids: string[]) {
        setView({ key: viewKey, selected: ids, expanded });
    }
    function retryRoster() {
        setLoad(undefined);
        reload((n) => n + 1);
    }
    return {
        path,
        load,
        ready,
        rows,
        summary,
        facts,
        loaded,
        params,
        group,
        route,
        routeId,
        routes,
        invalidRoute,
        school,
        schools,
        stats,
        courses,
        audit,
        previewStage,
        include,
        query,
        filters,
        enriched,
        visible,
        pageCount,
        page,
        current,
        courseKeys,
        eligible,
        selected,
        expanded,
        start,
        viewKey,
        toggle,
        select,
        update,
        clear,
        changeGroup,
        retryRoster,
        retryStats: () => retry((n) => n + 1),
    };
}
export type Insights = ReturnType<typeof useInsights>;
