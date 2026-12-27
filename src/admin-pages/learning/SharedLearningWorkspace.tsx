/**
 * @fileoverview 共享学习工作区，统一协调路线和课程库的 URL 选中状态、按需读取、写权限与未保存拦截。
 *
 * 数据来自 features/learning-data 的共享仓库和快照适配器，后端入口为
 * app/learning/routes.py（GET /routes、POST /routes、PUT /routes/{id}/draft）、
 * app/learning/courses.py（GET /courses、GET /courses/{id}、POST /courses）
 * 与 app/learning/capability_router.py（GET /capabilities），请求统一挂在 /api/auth/learning 前缀下。
 *
 * 视图由查询参数决定：?view=courses 打开课程库，?course= 与 ?chapter= 定位课程和章节；
 * 其余情况显示路线看板，?route= 选择路线。选中项全部写回 URL，刷新或分享链接都能还原。
 * 所有读取都绑定 AbortController，切换视图或选中项时取消过期响应，避免旧结果覆盖新状态。
 */

import { AdminModal } from '../../shared/AdminModal';
import { Alert, Button, Spin } from 'antd';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLogoutCheck } from '../../shared/adminViewSession';
import { AdminDraftScope, useDraftScope } from '../../shared/AdminDraftScope';
import { useBeforeUnload, useBlocker, useSearchParams, useLocation, useNavigate } from 'react-router';
import { useAdminSession } from '../../features/auth/session';
import CourseLibrary from '../../features/course-library/CourseLibrary';
import NewStandaloneCourse from '../../features/course-library/NewStandaloneCourse';
import {
    loadSharedCourse,
    loadSharedCourseDirectory,
    exampleRouteId,
    loadSharedRoute,
    loadSharedRouteReferences,
    readRouteCourseDirectory,
    readRouteDirectory,
    sharedRouteDraft,
} from '../../features/learning-data/sharedLearningSnapshot';
import {
    courseCreation,
    sharedLearningRepository,
    type CourseAvailability,
    type LearningCapabilities,
    type SharedCourse,
} from '../../features/learning-data/sharedCourseRepository';
import type { RouteContent, RouteRecord } from '../../features/learning-data/types';
import SharedRouteManagement from '../../features/learning-routes/SharedRouteManagement';
import { loadErrorMessage, useAbortableQuery } from '../../shared/useAbortableQuery';
import styles from './LearningWorkspace.module.css';

function readReferences(_key: string, signal: AbortSignal) {
    return loadSharedRouteReferences(signal);
}
/**
 * 组织共享路线和课程库两个视图，用 URL 保留选中项，并按会话能力开放写操作。
 *
 * 挂载后并行确认 capabilities、读取路线目录与编排课程目录，再按选中项加载路线详情；
 * 课程库只在 ?view=courses 时读取课程目录，路线引用统计再延后到目录可用之后。
 * 任一步失败都停留在当前视图并给出对应重试入口，已显示的课程目录在重读失败时仍会保留。
 */
export default function SharedLearningWorkspace() {
    const { identity } = useAdminSession();
    const hasBusinessAccess = identity.write_capabilities?.['business_admin'] === true;
    const [params, setParams] = useSearchParams();
    // 只有显式 view=courses 才进入课程库，其余参数组合一律回到路线看板。
    const members = params.get('view') === 'members';
    const location = useLocation();
    const navigate = useNavigate();
    // 只放行已由子表单确认的特定目标，浏览器后退、前进仍需检查草稿。
    const confirmedSearch = useRef<string | null>(null);
    const courses = params.get('view') === 'courses';
    const courseId = params.get('course') ?? undefined;
    const sourceRouteId =
        params.get('routeSource') === exampleRouteId ? undefined : (params.get('routeSource') ?? undefined);
    useEffect(() => {
        if (params.get('route') !== exampleRouteId && params.get('routeSource') !== exampleRouteId) return;
        const next = new URLSearchParams(params);
        for (const key of ['route', 'routeSource']) if (next.get(key) === exampleRouteId) next.delete(key);
        setParams(next, { replace: true });
    }, [params, setParams]);
    const creating = courses && params.get('create') === 'course' && !courseId;
    const heading = creating
        ? '新建课程'
        : courseId
          ? '课程详情'
          : courses
            ? '课程库'
            : members
              ? '适用成员'
              : '学习路线';
    const [revision, setRevision] = useState(0);
    const [catalogAttempt, setCatalogAttempt] = useState(0);
    const [catalog, setCatalog] = useState<{ items?: SharedCourse[]; error?: string }>();
    // 未保存的路线会阻止离开工作区或切换到课程库。
    const [routeDirty, setRouteDirty] = useState(false);
    // 新建课程与编辑已有课程各有一份脏状态，任一份未保存都要拦截离开。
    const courseDirty = useRef(false);
    const courseSaving = useRef(false);
    const trackCourseDirty = useCallback((value: boolean) => {
        courseDirty.current = value;
    }, []);
    const editingDirty = useRef(false);
    const editingSaving = useRef(false);
    const [isCourseSaving, setCourseSaving] = useState(false);
    const trackCourseSaving = useCallback((value: boolean) => {
        courseSaving.current = value;
        setCourseSaving(value);
    }, []);
    const [isEditingSaving, setEditingSaving] = useState(false);
    const { entries, pending, busy } = useDraftScope();
    useLogoutCheck(() =>
        busy() || courseSaving.current || editingSaving.current
            ? 'busy'
            : pending() || courseDirty.current || editingDirty.current || routeDirty
              ? 'dirty'
              : undefined,
    );
    // 路线目录和编排候选仅在路线视图加载。创建课程后递增版本触发刷新。
    // 由路线进入课程时保留来源三栏、草稿和滚动位置。跨模块导航仍按草稿保护处理。
    const keepBoard = !courses || Boolean(sourceRouteId && courseId);
    const routeKey = keepBoard ? String(revision) : undefined;
    const directory = useAbortableQuery(routeKey, readRouteDirectory);
    const courseDirectory = useAbortableQuery(routeKey, readRouteCourseDirectory);
    const wasInCourse = useRef(courses);
    const reloadCourseDirectory = courseDirectory.retry;
    useEffect(() => {
        if (wasInCourse.current && !courses && routeKey) reloadCourseDirectory();
        wasInCourse.current = courses;
    }, [courses, routeKey, reloadCourseDirectory]);
    // 普通路线目录排除已归档项。历史资料和课程引用仍使用完整数据源。
    const routes = directory.result?.value?.filter((route) => route.databaseStatus !== 'archived');
    const requestedRouteId = params.get('route');
    // URL 中的路线可能已被删除或从未存在，此时回退到目录第一条，避免看板出现空白。
    const selectedRouteId =
        routes?.find(({ route_id }) => route_id === requestedRouteId)?.route_id ?? routes?.[0]?.route_id;
    const blocker = useBlocker(({ currentLocation, nextLocation }) => {
        const pathChanged = currentLocation.pathname !== nextLocation.pathname;
        const confirmed = confirmedSearch.current;
        confirmedSearch.current = null;
        if (!pathChanged && confirmed === nextLocation.search) {
            return false;
        }
        const next = new URLSearchParams(nextLocation.search);
        const differentRoute = (next.get('route') ?? routes?.[0]?.route_id) !== selectedRouteId;
        // 同一课程内部的章节切换共用一份课程草稿，离开课程时仍拦截未保存输入。
        const sameCourse =
            !pathChanged &&
            courses &&
            courseId &&
            next.get('view') === 'courses' &&
            next.get('course') === courseId &&
            (next.get('routeSource') ?? undefined) === sourceRouteId &&
            next.get('route') === params.get('route');
        if (sameCourse && !pending() && !editingSaving.current && !courseSaving.current) return false;
        const courseBusy =
            pending() || courseDirty.current || courseSaving.current || editingDirty.current || editingSaving.current;

        return (
            (courseBusy && (pathChanged || currentLocation.search !== nextLocation.search)) ||
            (routeDirty &&
                (pathChanged ||
                    differentRoute ||
                    (next.get('view') === 'courses' && next.get('routeSource') !== selectedRouteId)))
        );
    });
    useBeforeUnload(
        useCallback(
            (event) => {
                if (
                    pending() ||
                    routeDirty ||
                    courseDirty.current ||
                    courseSaving.current ||
                    editingDirty.current ||
                    editingSaving.current
                ) {
                    event.preventDefault();
                    event.returnValue = true;
                }
            },
            [routeDirty, pending],
        ),
    );
    const [capabilityError, setCapabilityError] = useState(false);
    const [capabilities, setCapabilities] = useState<LearningCapabilities>();
    const [createdName, setCreatedName] = useState('');
    const rosterId =
        members && (!requestedRouteId || selectedRouteId === requestedRouteId) ? selectedRouteId : undefined;
    function setRosterRouteId(id?: string) {
        const next = new URLSearchParams(params);
        if (id) {
            next.set('view', 'members');
            next.set('route', id);
            setParams(next, { state: { returnToBoard: location.search } });
        } else {
            next.delete('view');
            const previous = location.state?.returnToBoard;
            if (
                typeof previous === 'string' &&
                (new URLSearchParams(previous).get('route') ?? routes?.[0]?.route_id) === selectedRouteId
            ) {
                confirmedSearch.current = previous;
                navigate(-1);
            } else {
                confirmedSearch.current = next.size ? '?' + next.toString() : '';
                setParams(next, { replace: true });
            }
        }
    }
    const detail = useAbortableQuery(keepBoard ? selectedRouteId : undefined, loadSharedRoute);
    const selectedDetail = detail.result?.value;
    // 只把选中路线的完整详情合入快照，其余路线仍是摘要，看板因此只需读取一条详情。
    const snapshot = routes && {
        routes: routes.map((route) => (route.route_id === selectedDetail?.route_id ? selectedDetail : route)),
        courses: courseDirectory.result?.value ?? [],
    };

    // 能力读取失败按只读处理：写入口保持隐藏，读取功能不受影响；创建课程后随 revision 重新读取。
    useEffect(() => {
        const controller = new AbortController();
        void sharedLearningRepository
            .capabilities(controller.signal)
            .then((value) => {
                if (!controller.signal.aborted) {
                    setCapabilities(value);
                    setCapabilityError(false);
                }
            })
            .catch(() => {
                if (!controller.signal.aborted) {
                    setCapabilities(undefined);
                    setCapabilityError(true);
                }
            });
        return () => controller.abort();
    }, [revision]);

    // 目录保留旧数据和本地筛选，返回列表时发起新读取。
    const catalogVisible = courses && !courseId && !creating;
    const hasCatalog = !!catalog?.items;

    // 每次重新进入目录都整份重取；失败时保留上一批 items，只叠加错误提示，避免列表闪空。
    useEffect(() => {
        if (!catalogVisible) return;
        const controller = new AbortController();
        void loadSharedCourseDirectory(controller.signal)
            .then((items) => {
                if (!controller.signal.aborted) setCatalog({ items });
            })
            .catch((error: unknown) => {
                if (!controller.signal.aborted)
                    setCatalog((previous) => ({ items: previous?.items, error: loadErrorMessage(error) }));
            });
        return () => controller.abort();
    }, [catalogVisible, catalogAttempt]);

    // 按列表和课程分别读取，切换或重试时旧引用立即失效。章节间共用本轮结果。
    const referencesKey =
        catalogVisible && hasCatalog ? 'catalog' : courses && courseId && !creating ? 'course:' + courseId : undefined;
    const { result: references, retry: retryReferences } = useAbortableQuery(referencesKey, readReferences);

    // 标题跟随视图切换；卸载时恢复站点默认标题，避免离开后仍显示“课程库”。
    useEffect(() => {
        if (courses && courseId) return;
        document.title = heading + ' · 卓工协会管理后台';
        return () => {
            document.title = '卓工协会 · 综合管理后台';
        };
    }, [heading, courseId, courses]);

    /**
     * 用写入响应就地更新目录和当前详情，保留服务端分配的阶段 ID 与校验时间。
     *
     * 不重新拉取目录，避免刚保存的路线在列表中短暂消失；新建的路线追加到末尾，
     * 详情只在命中所选路线时覆盖。
     *
     * @param route 写入成功后返回的完整路线。
     * @returns 原样返回该路线，供编辑器更新下一次写入的基准。
     */
    function updateRoute(route: RouteRecord) {
        if (routeKey !== undefined)
            directory.setResult((entry) => {
                if (entry?.key !== routeKey || !entry.value) return entry;
                const exists = entry.value.some(({ route_id }) => route_id === route.route_id);
                const value = exists
                    ? entry.value.map((item) => (item.route_id === route.route_id ? route : item))
                    : [...entry.value, route];
                return { key: routeKey, value };
            });
        if (route.route_id === selectedRouteId) detail.setResult({ key: route.route_id, value: route });
        return route;
    }

    /**
     * 创建路线草稿，并把服务端返回的记录并入当前列表。
     *
     * @param content 新路线的名称、期次和初始阶段。
     * @returns 持久化后的路线详情，含服务端分配的 ID 与更新时间。
     * @throws 服务拒绝创建或响应不完整时保留接口错误，由调用方在弹窗内展示。
     */
    async function createRoute(content: RouteContent) {
        return updateRoute(await sharedRouteDraft.create(content));
    }

    /**
     * 保存路线草稿，并同步下一次写入所需的更新时间。
     *
     * 新建阶段由服务端分配 ID，因此要把编辑前已有的阶段 ID 一并传回，避免把旧阶段当成新增。
     *
     * @param id 要保存的路线 ID。
     * @param content 管理员编辑后的草稿。
     * @param expectedUpdatedAt 编辑前记录的服务端更新时间，用于并发写入校验。
     * @param persistedStageIds 编辑前已持久化的阶段 ID，用于区分新增阶段。
     * @returns 保存后的路线详情，含新的更新时间。
     * @throws 版本冲突或保存失败时保留接口错误，编辑器据此保留未提交的修改。
     */
    async function saveRoute(
        id: string,
        content: RouteContent,
        expectedUpdatedAt: string,
        persistedStageIds: ReadonlySet<string>,
    ) {
        return updateRoute(await sharedRouteDraft.save(id, content, expectedUpdatedAt, persistedStageIds));
    }

    // 只有服务端明确返回 true 才注入写入入口；能力缺失或读取失败时保持只读。
    const canWriteRoutes = hasBusinessAccess && capabilities?.['can_write_routes'] === true;
    const routeActions = canWriteRoutes ? { create: createRoute, save: saveRoute } : undefined;

    /**
     * 在路线和课程库之间切换，并保留路线选择。
     *
     * 这里重建查询串而不是逐个删除参数，离开视图时课程与章节定位会自然失效。
     *
     * @param showCourses 是否打开课程库。
     */
    function chooseView(showCourses: boolean) {
        if (courses === showCourses && !creating && !courseId) return;
        if (showCourses && !sourceRouteId && courses && (courseId || creating)) {
            chooseCourse();
            return;
        }
        if (!showCourses && sourceRouteId && courseId) {
            chooseCourse();
            return;
        }
        if (
            !showCourses &&
            sourceRouteId &&
            location.state?.courseFromRoute === sourceRouteId &&
            !params.has('chapter')
        ) {
            navigate(-1);
            return;
        }
        const route = params.get('route');
        const next = new URLSearchParams();
        if (showCourses) next.set('view', 'courses');
        if (route) next.set('route', route);
        setParams(next);
    }

    /**
     * 切换课程详情，并清除上一门课的章节参数。
     *
     * 保留 ?route=，从课程返回路线看板时仍停留在原来的路线。
     *
     * @param courseId 要打开的课程 ID，省略时返回课程目录。
     */
    function chooseCourse(courseId?: string) {
        // 路线和列表进入同一课程时返回目标不同。深链没有可信历史记录，直接回到指定路线。
        const depth = location.state?.chapterFromCourse ? 2 : 1;
        if (!courseId && !sourceRouteId && (location.state?.courseFromList || location.state?.creatingFromList)) {
            navigate(-depth);
            return;
        }
        if (!courseId && sourceRouteId) {
            if (location.state?.courseFromRoute === sourceRouteId) navigate(-depth);
            else setParams(new URLSearchParams({ route: sourceRouteId }), { replace: true });
            return;
        }
        const next = new URLSearchParams(params);
        next.set('view', 'courses');
        next.delete('chapter');
        next.delete('routeSource');
        next.delete('version');
        next.delete('create');
        next.delete('edit');
        if (courseId) next.set('course', courseId);
        else next.delete('course');
        setParams(next, { state: courseId ? { courseFromList: true } : undefined });
    }

    /**
     * 更新课程详情中的选中章节。
     *
     * 章节只影响详情内的任务定位，不改变课程目录的筛选条件。
     *
     * @param chapterId 章节 ID，省略时清除选择。
     */
    function chooseChapter(chapterId?: string) {
        const next = new URLSearchParams(params);
        if (chapterId) next.set('chapter', chapterId);
        else next.delete('chapter');
        if (!chapterId && location.state?.chapterFromCourse === courseId) {
            navigate(-1);
            return;
        }
        // 新增章节在本地弹窗应用成功后切入同一份草稿，放行这一笔明确的内部导航。
        const pushChild = !!chapterId && !params.has('chapter');
        confirmedSearch.current = '?' + next.toString();
        setParams(next, {
            replace: !pushChild,
            state: { ...location.state, chapterFromCourse: pushChild ? courseId : location.state?.chapterFromCourse },
        });
    }

    /**
     * 从路线右栏直达课程章节，并保留返回路线时的选中项。
     *
     * 四个参数一次写入，顺序无关；刷新或分享后的地址能复现同一章节。
     *
     * @param target 路线、课程与章节的定位信息。
     */
    function openRouteCourse({
        courseId,
        chapterId,
        routeId,
        edit,
    }: {
        courseId: string;
        chapterId?: string;
        routeId: string;
        edit?: boolean;
    }) {
        const next = new URLSearchParams({ view: 'courses', course: courseId, route: routeId, routeSource: routeId });

        if (edit) next.set('edit', 'course');
        if (chapterId) next.set('chapter', chapterId);
        next.delete('version');
        setParams(next, { state: { courseFromRoute: routeId } });
    }

    function openStandaloneCourse() {
        const next = new URLSearchParams(params);

        next.set('view', 'courses');
        next.set('create', 'course');
        setCreatedName('');
        setParams(next, { state: { creatingFromList: true } });
    }

    function finishStandaloneCourse(id: string, notice: string) {
        const next = new URLSearchParams(params);

        // 回执已核实。导航阻塞器同步读 ref，不能依赖前一次渲染的保存状态。
        courseDirty.current = false;
        trackCourseSaving(false);
        next.delete('create');
        next.set('course', id);
        next.delete('version');
        setCreatedName(notice);
        setRevision((value) => value + 1);
        confirmedSearch.current = '?' + next.toString();
        setParams(next, { replace: true, state: { courseFromList: location.state?.creatingFromList === true } });
    }

    function refreshAfterAvailability(saved: CourseAvailability[]) {
        const changed = new Map(saved.map((row) => [row.course_id, row]));
        setCatalog((previous) => ({
            ...previous,
            items: previous?.items?.map((row) => ({ ...row, ...changed.get(row.course_id) })),
        }));
        setCatalogAttempt((value) => value + 1);
    }

    const canWriteCourseVersions = hasBusinessAccess && capabilities?.['can_write_course_versions'] === true;
    const canCreateCourse = canWriteCourseVersions && capabilities?.['can_create_course'] === true;
    const canManageAvailability = hasBusinessAccess && capabilities?.['can_manage_course_availability'] === true;

    /** 两个视图共用同一组切换按钮，课程库把它渲染在自己的页眉右侧。 */
    const tabs = (
        <nav data-learning-views="" className={styles.tabs} aria-label="学习路径视图">
            <Button type={courses ? 'text' : 'primary'} aria-pressed={!courses} onClick={() => chooseView(false)}>
                路线管理
            </Button>
            <Button type={courses ? 'primary' : 'text'} aria-pressed={courses} onClick={() => chooseView(true)}>
                课程库
            </Button>
        </nav>
    );

    // 离开拦截弹窗的文案：停在课程视图时提示课程草稿，其余情况提示路线草稿。
    const leavingCourse = creating || Boolean(courseId);
    const anyCourseSaving = isCourseSaving || isEditingSaving;

    // 课程库与路线看板互斥渲染；进入课程库后路线目录停止读取，返回时由 effect 重新发起。
    return (
        <AdminDraftScope value={entries}>
            <section className={styles.workspace}>
                {createdName && courses && (
                    <Alert type="success" showIcon closable onClose={() => setCreatedName('')} title={createdName} />
                )}
                {creating ? (
                    <>
                        <header className={styles.heading}>
                            <h1>{heading}</h1>
                            {tabs}
                        </header>
                        {canCreateCourse ? (
                            <NewStandaloneCourse
                                onDirty={trackCourseDirty}
                                onSaving={trackCourseSaving}
                                onCancel={() => chooseCourse()}
                                onSaved={finishStandaloneCourse}
                            />
                        ) : capabilityError ? (
                            <Alert
                                type="error"
                                title="新建课程权限读取失败"
                                action={<Button onClick={() => setRevision((value) => value + 1)}>重试</Button>}
                            />
                        ) : capabilities ? (
                            <Alert type="warning" title="当前账号无权新建课程。" />
                        ) : (
                            <Spin />
                        )}
                    </>
                ) : courses ? (
                    <CourseLibrary
                        courses={catalog?.items}
                        catalogError={catalog?.error}
                        retryCatalog={() => {
                            setCatalog(undefined);
                            setCatalogAttempt((value) => value + 1);
                        }}
                        routes={references?.value}
                        referencesError={references?.error}
                        retryReferences={retryReferences}
                        headerActions={tabs}
                        courseId={courseId}
                        onSelectCourse={chooseCourse}
                        chapterId={params.get('chapter') ?? undefined}
                        sourceRouteId={sourceRouteId}
                        startEditing={params.get('edit') === 'course'}
                        onAvailabilityChanged={canManageAvailability ? refreshAfterAvailability : undefined}
                        onSelectChapter={chooseChapter}

                        canWriteCourseVersions={canWriteCourseVersions}
                        onCreateCourse={canCreateCourse ? openStandaloneCourse : undefined}
                        onEditingDirty={(value) => {
                            editingDirty.current = value;
                        }}
                        onEditingSaving={(value) => {
                            editingSaving.current = value;
                            setEditingSaving(value);
                        }}
                    />
                ) : null}
                {keepBoard && (
                    <>
                        {!courses && !snapshot && (
                            <header className={styles.heading}>
                                <h1>{heading}</h1>
                                {tabs}
                            </header>
                        )}
                        {!courses && directory.result?.error && (
                            <Alert
                                type="error"
                                title={directory.result.error}
                                action={
                                    <Button autoInsertSpace={false} onClick={directory.retry}>
                                        重试路线目录
                                    </Button>
                                }
                            />
                        )}
                        {!courses && courseDirectory.result?.error && (
                            <Alert
                                type="warning"
                                title="编排课程目录加载失败"
                                description={courseDirectory.result.error}
                                action={
                                    <Button autoInsertSpace={false} onClick={courseDirectory.retry}>
                                        重试课程目录
                                    </Button>
                                }
                            />
                        )}
                        {snapshot ? (
                            <SharedRouteManagement
                                hidden={courses}
                                snapshot={snapshot}
                                onDirty={setRouteDirty}
                                onCourseSaving={trackCourseSaving}
                                newCourseActions={(cancel) => (
                                    <nav data-learning-views="" className={styles.tabs} aria-label="学习路径视图">
                                        <Button type="text" onClick={cancel}>
                                            路线管理
                                        </Button>
                                        <Button type="primary" aria-pressed onClick={() => chooseView(true)}>
                                            课程库
                                        </Button>
                                    </nav>
                                )}
                                headerActions={tabs}
                                sharedDraftActions={routeActions}
                                canCreateCourse={canCreateCourse}
                                onOpenSharedCourse={openRouteCourse}
                                onEditSharedCourse={
                                    canWriteCourseVersions
                                        ? (target) => openRouteCourse({ ...target, edit: true })
                                        : undefined
                                }
                                selectedRouteId={selectedRouteId}
                                rosterRouteId={rosterId}
                                setRosterRouteId={setRosterRouteId}
                                onArchived={(id) => {
                                    // 归档只移除目录当前项，不整页重载，不丢失其他路线和课程库的查看位置。
                                    const nextId = routes?.find((route) => route.route_id !== id)?.route_id;
                                    directory.setResult((current) =>
                                        current?.value && current.key === routeKey
                                            ? { ...current, value: current.value.filter((row) => row.route_id !== id) }
                                            : current,
                                    );
                                    const next = new URLSearchParams(nextId ? { route: nextId } : {});
                                    confirmedSearch.current = next.size ? '?' + next.toString() : '';
                                    setParams(next, { replace: true });
                                }}
                                onSelectRoute={(id) => {
                                    const next = new URLSearchParams({ route: id });
                                    confirmedSearch.current = '?' + next.toString();
                                    setParams(next);
                                }}
                                detailPending={Boolean(selectedRouteId && !detail.result)}
                                detailError={detail.result?.error}
                                retryDetail={detail.retry}
                                loadRoute={loadSharedRoute}
                                loadCourse={loadSharedCourse}
                            />
                        ) : (
                            !courses && !directory.result?.error && <Spin />
                        )}
                    </>
                )}
                <AdminModal
                    open={blocker.state === 'blocked'}
                    title={members ? '离开适用成员？' : leavingCourse ? '离开课程编辑？' : '离开路线编辑？'}

                    okText="放弃并离开"
                    cancelText="继续编辑"
                    okType="default"
                    okButtonProps={{ danger: true, disabled: anyCourseSaving || busy() }}
                    onOk={() => {
                        if (anyCourseSaving || busy()) return;
                        courseDirty.current = false;
                        courseSaving.current = false;
                        editingDirty.current = false;
                        editingSaving.current = false;
                        if (creating) courseCreation(identity.id).finish();
                        blocker.proceed?.();
                    }}
                    onCancel={() => blocker.reset?.()}
                >
                    {busy()
                        ? '正在提交修改，请等待完成。'
                        : anyCourseSaving
                          ? '正在保存课程，请等待完成。'
                          : leavingCourse
                            ? creating && courseCreation(identity.id).pending()
                                ? '请先核对课程库。放弃将结束本次建课，已写入的内容不会撤销。'
                                : '当前课程有未保存的修改。'
                            : members
                              ? '离开将丢弃当前名单中未保存的变更。'
                              : '当前路线有未保存的修改。'}
                </AdminModal>
            </section>
        </AdminDraftScope>
    );
}
