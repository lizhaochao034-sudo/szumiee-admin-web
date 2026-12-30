// 维护阶段与课程选择、草稿编排和离开保护，沿用原状态顺序。
import { useAdminConfirm } from '../../../shared/useAdminConfirm';
import { clearPrerequisites, prerequisites } from '../../learning-data/routeDraftRelations';
import { STAGE_LEVELS } from '../../learning-data/types';
import { useEffect, useImperativeHandle, useLayoutEffect, useState } from 'react';
import type { CourseContent, CourseRef, Stage, StageLevel } from '../../learning-data/types';
import {
    arrangementCount,
    planArrangement,
    prerequisiteOptions,
    type ArrangementFields,
    type ArrangementTransform,
} from '../course-arrangement';
import { type GuardAction, keepArrangement, type ArrangementProps } from '../arrangement/arrangementModel';

// 维护阶段与课程选择、草稿编排和离开保护，沿用原状态顺序。
export function useRouteArrangement({
    content,
    hidden,
    courses,
    edit: editRoute,
    disabled,
    readOnly = false,
    ref,
    onPendingChange,
    selection,
    requestedSelection,
    onCreateCourse,
    enableEdit,
    onOpenSharedCourse,
    loadCourse,
}: ArrangementProps) {
    const confirmAction = useAdminConfirm();
    const [stageId, setStageId] = useState<string | null>(selection?.stageId ?? null);
    const [courseId, setCourseId] = useState<string | null>(selection?.courseId ?? null);
    const [lastSelection, setLastSelection] = useState(requestedSelection);
    if (lastSelection !== requestedSelection) {
        setLastSelection(requestedSelection);
        if (requestedSelection) {
            setStageId(requestedSelection.stageId);
            setCourseId(requestedSelection.courseId);
        }
    }
    const [addingTo, setAddingTo] = useState<string | null>(null);
    const [pendingFields, setPendingFields] = useState<ArrangementFields | null>(null);
    const [showFieldError, setShowFieldError] = useState(false);
    const [guardAction, setGuardAction] = useState<GuardAction | null>(null);
    const [deleteId, setDeleteId] = useState<string | null>(null);
    // 只读预览复用同一套渲染，抽走编辑回调后，后续按钮与 guard 分支自然失效。
    const edit = readOnly ? undefined : editRoute;
    const { stages } = content;
    // 选中阶段被移除后回退到首个阶段，避免阶段面板和课程列表同时空置。
    const stage = stages.find((item) => item.stage_id === stageId) ?? stages[0];
    const addStageIndex = stages.findIndex((item) => item.stage_id === addingTo);
    const addTarget = stages[addStageIndex];
    // 选中课程被删除或移到其他阶段后回退到当前阶段首门课程。
    const selected = stage?.courses.find((item) => item.course_id === courseId) ?? stage?.courses[0];
    const selectedIndex = stage && selected ? stage.courses.indexOf(selected) : -1;
    const catalog = new Map(courses.map((item) => [item.course_id, item]));
    const references = stages.flatMap((item) => item.courses);
    // 看板一律展示课程当前内容，旧引用标识只在保存路线时使用。
    const courseContent = (ref: CourseRef) => catalog.get(ref.course_id)?.databaseContent;
    /**
     * 生成课程引用的可读名称。
     *
     * @param ref 要展示的课程引用。
     * @returns 课程名称，缺失时依次回退到草稿名称和标识。
     */
    const displayName = (ref: CourseRef) =>
        courseContent(ref)?.name || ref.sharedVersionName || catalog.get(ref.course_id)?.draft?.name || ref.course_id;
    const detailId = loadCourse ? selected?.course_id : undefined;
    const detailKey = detailId && JSON.stringify([detailId, hidden]);
    // 重试序号既用于重新发起失败的请求，也参与下面的过期响应判断。
    const [attempt, setAttempt] = useState(0);
    const [loaded, setLoaded] = useState<{ id: string; attempt: number; value?: CourseContent; error?: string }>();
    // id 与重试序号同时匹配才采用缓存结果：切换课程、离开看板或点击重试后，
    // 上一次请求的迟到响应会在这里被丢弃，不会覆盖当前课程的加载状态。
    const detail = loaded?.id === detailKey && loaded?.attempt === attempt ? loaded : undefined;
    // 共享课程读取完成前保持为空，界面显示加载或错误提示，而不是其他课程的章节。
    const selectedContent = detailId ? detail?.value : selected ? courseContent(selected) : undefined;

    // detailId、加载器或重试序号变化时重新请求；清理阶段中止上一次请求，
    // 与上面的守卫一起保证只渲染最新一次结果。
    useEffect(() => {
        if (hidden || !detailId || !detailKey || !loadCourse) return;
        const controller = new AbortController();
        const request = loadCourse(detailId, controller.signal);
        void request
            .then((record) => {
                // 响应必须指向当前选中的课程，否则按过期结果处理。
                if (!record.databaseContent || record.course_id !== detailId) throw new Error('未读取到所选课程详情。');
                if (!controller.signal.aborted) setLoaded({ id: detailKey, attempt, value: record.databaseContent });
            })
            .catch((error: unknown) => {
                if (!controller.signal.aborted)
                    setLoaded({
                        id: detailKey,
                        attempt,
                        error: error instanceof Error ? error.message : '课程内容不可用。',
                    });
            });
        return () => controller.abort();
    }, [detailId, detailKey, loadCourse, attempt, hidden]);
    const used = new Set(references.map((ref) => ref.course_id));
    const baseFields =
        stage && selected
            ? {
                  stageId: stage.stage_id,
                  order: String(selectedIndex + 1),
                  prerequisiteIds: prerequisites(selected),
              }
            : null;
    // 任一字段与草稿不同才算待应用调整，guard 依赖这个判断决定是否拦截。
    const fields = pendingFields ?? baseFields;
    const pending = Boolean(
        edit &&
        fields &&
        baseFields &&
        (fields.stageId !== baseFields.stageId ||
            fields.order !== baseFields.order ||
            JSON.stringify(fields.prerequisiteIds) !== JSON.stringify(baseFields.prerequisiteIds)),
    );
    // 位置上限随目标阶段变化：换阶段时先按目标阶段重算，再允许输入。
    const destination = stages.find((item) => item.stage_id === fields?.stageId);
    const maxOrder = destination && selected ? arrangementCount(destination, selected.course_id) : 0;
    // 前置候选来自同一份试排结果，下拉里能选到的课程都是校验会接受的。
    const candidates = selected && fields ? prerequisiteOptions(stages, selected.course_id, fields) : [];
    // 试排与校验在渲染期完成，错误提示、位置上限和前置候选因此都基于同一份输入。
    const result = selected && fields && pending ? planArrangement(content, selected.course_id, fields) : null;
    const issue = result && 'error' in result ? result.error : null;
    // 已选前置不在候选中（例如顺序被调后）时标红，但保留原值让用户看到冲突项。
    const invalidSelection =
        fields?.prerequisiteIds.some((id) => !candidates.some((item) => item.course_id === id)) ?? false;
    // 删除弹窗需要预先列出会被清空前置关系的课程，确认后再执行删除。
    const deleteTarget = references.find((item) => item.course_id === deleteId);
    const deleteDependents = deleteTarget
        ? references.filter((item) => item !== deleteTarget && prerequisites(item).includes(deleteId!))
        : [];
    /**
     * 查找路线内引用的课程名称。
     *
     * @param id 用于匹配现有路线引用的课程标识。
     * @returns 引用的展示名称或课程不存在提示。
     */
    const courseName = (id: string) => {
        const item = references.find((item) => item.course_id === id);
        return item ? displayName(item) : '课程不存在';
    };
    // 把 planArrangement 的错误码翻译成提示；dependents 需要列出受影响的课程名称。
    const issueText =
        issue === 'stage'
            ? '请选择有效的阶段。'
            : issue === 'order'
              ? '请输入 1 到 ' + maxOrder + ' 之间的整数。'
              : issue === 'prerequisite'
                ? '前置课程必须属于同一阶段并排在当前课之前，不可重复。'
                : result && 'ids' in result
                  ? '此位置会使以下课程的前置关系失效：' + result.ids.map(courseName).join('、') + '。请调整顺序。'
                  : null;

    /**
     * 拦截可能丢失当前编排调整的操作。
     *
     * @param next 接收已确认转换并继续执行的回调。
     */
    function guard(next: GuardAction) {
        // 有未应用调整时先让用户选择处理方式，转换统一在 applyArrangement 中执行。
        if (pending) setGuardAction(() => next);
        else {
            // 无需拦截时清掉可能残留的暂存字段，避免旧表单值带到下一次操作。
            if (pendingFields) clearPending();
            next(keepArrangement);
        }
    }

    // 句柄只暴露 guard，让外层在切换、保存前先处理未应用的调整。
    useImperativeHandle(ref, () => ({ guard }));
    // 在绘制前同步外层的未保存状态，导航守卫据此拦截离开。
    useLayoutEffect(() => {
        onPendingChange?.(pending);
    }, [onPendingChange, pending]);
    // 卸载时复位，避免离开页面后仍以旧状态拦截导航。
    useLayoutEffect(
        () => () => {
            onPendingChange?.(false);
        },
        [onPendingChange],
    );

    /**
     * 清空尚未应用的课程编排字段及其错误提示。
     */
    function clearPending() {
        setPendingFields(null);
        setShowFieldError(false);
    }

    /**
     * 记录尚未应用的编排字段。
     * 输入变化后清除旧错误，等用户再次尝试应用时校验。
     *
     * @param next 当前表单中的目标阶段、顺序和前置课程。
     */
    function changeFields(next: ArrangementFields) {
        setPendingFields(next);
        setShowFieldError(false);
    }

    /**
     * 把经 planArrangement 校验过的编排应用到路线草稿。
     *
     * 校验失败时只标记字段错误，不改动草稿；成功后同步选中的阶段与课程，
     * 并把同一转换传给 next，让调用方在应用后的内容上继续操作。
     *
     * @param next 应用成功后继续执行的回调，缺省时只更新草稿。
     */
    function applyArrangement(next?: GuardAction) {
        if (!edit || disabled || !fields || !selected || !result) return;
        if ('error' in result) {
            setShowFieldError(true);
            return;
        }
        edit(result.transform);
        setStageId(fields.stageId);
        setCourseId(selected.course_id);
        clearPending();
        setGuardAction(null);
        next?.(result.transform);
    }

    /**
     * 对当前阶段应用不可变更新。
     *
     * @param transform 根据阶段当前值计算下一状态的转换。
     */
    function updateStage(transform: (item: Stage) => Stage) {
        if (!stage) return;
        edit?.((value) => ({
            ...value,
            stages: value.stages.map((item) => (item.stage_id === stage.stage_id ? transform(item) : item)),
        }));
    }

    /**
     * 修改选中阶段的等级。
     * 与目标等级已存在的阶段互换等级，课程跟随原有阶段标识，并按等级重新排序。
     *
     * @param level 用户选择的目标阶段等级。
     */
    function changeStageLevel(level: StageLevel) {
        if (!edit || !stage || disabled || level === stage.level) return;
        guard(() => {
            setStageId(stage.stage_id);
            edit((value) => {
                const current = value.stages.find((item) => item.stage_id === stage.stage_id);
                if (!current || current.level === level) return value;
                return {
                    ...value,
                    stages: value.stages
                        .map((item) => {
                            if (item.stage_id === current.stage_id) return { ...item, level };
                            if (item.level === level) return { ...item, level: current.level };
                            return item;
                        })
                        .sort((a, b) => STAGE_LEVELS.indexOf(a.level) - STAGE_LEVELS.indexOf(b.level)),
                };
            });
        });
    }

    /**
     * 更新选中课程的路线引用。
     *
     * @param transform 根据已有引用生成新引用的函数。
     */
    function updateReference(transform: (ref: CourseRef) => CourseRef) {
        if (!selected) return;
        updateStage((item) => ({
            ...item,
            courses: item.courses.map((ref) => (ref.course_id === selected.course_id ? transform(ref) : ref)),
        }));
    }

    /**
     * 新建一个尚未使用等级的阶段并选中。
     * 没有可用等级时保持现有草稿。
     */
    function addStage() {
        const level = STAGE_LEVELS.find((value) => !stages.some((item) => item.level === value));
        if (!level) return;
        const stage_id = crypto.randomUUID();
        edit?.((value) => ({
            ...value,
            stages: [...value.stages, { stage_id, level, courses: [] }].sort(
                (a, b) => STAGE_LEVELS.indexOf(a.level) - STAGE_LEVELS.indexOf(b.level),
            ),
        }));
        setStageId(stage_id);
        setCourseId(null);
    }

    /**
     * 确认后移除所选阶段并清理指向其课程的前置关系。
     *
     * @param transform 用户刚确认的编排转换，用于计算阶段实际包含的课程。
     */
    async function removeStage(transform: ArrangementTransform) {
        const target = transform(content).stages.find((item) => item.stage_id === stage?.stage_id);
        if (!target) return;
        const removedIds = new Set(target.courses.map((item) => item.course_id));
        const affected = transform(content)
            .stages.flatMap((item) => item.courses)
            .filter((ref) => !removedIds.has(ref.course_id) && prerequisites(ref).some((id) => removedIds.has(id)));
        const message = target.courses.length
            ? '将移除阶段内的课程引用，课程原件保留。' +
              (affected.length ? '以下课程将解除对本阶段的依赖：' + affected.map(displayName).join('、') : '')
            : '确定移除该阶段？';
        if (!(await confirmAction('移除' + target.level + '阶段？', '确认移除', { content: message }))) return;
        edit?.((value) => ({
            ...value,
            stages: clearPrerequisites(
                value.stages.filter((item) => item.stage_id !== target.stage_id),
                removedIds,
            ),
        }));
        if (fields?.stageId === target.stage_id || transform === keepArrangement) {
            setStageId(null);
            setCourseId(null);
        }
    }

    /**
     * 从路线移除指定课程引用并清理相关前置依赖。
     *
     * @param id 要移除的课程标识。
     */
    function removeCourse(id: string) {
        const removedIds = new Set([id]);
        edit?.((value) => ({
            ...value,
            stages: clearPrerequisites(
                value.stages.map((item) => ({
                    ...item,
                    courses: item.courses.filter((ref) => ref.course_id !== id),
                })),
                removedIds,
            ),
        }));
        if (selected?.course_id === id) setCourseId(null);
        setDeleteId(null);
    }

    /**
     * 完成删除前的编排确认。
     * 应用待定调整后若发现依赖列表变化，则重新展示详情供确认。
     *
     * @param id 本次已确认要移除的课程标识。
     */
    function confirmDelete(id: string) {
        if (!pending) {
            removeCourse(id);
            return;
        }
        setDeleteId(null);
        guard((transform) => {
            const changed = transform(content)
                .stages.flatMap((stage) => stage.courses)
                .filter((item) => item.course_id !== id && prerequisites(item).includes(id));
            const confirmed = new Set(deleteDependents.map((item) => item.course_id));
            // 若应用调整后依赖列表改变，先展示新列表再要求确认。
            if (changed.length !== confirmed.size || changed.some((item) => !confirmed.has(item.course_id)))
                setDeleteId(id);
            else removeCourse(id);
        });
    }

    // 三栏看板共用相同的选中项和草稿保护。
    return {
        content,
        courses,
        disabled,
        readOnly,
        onCreateCourse,
        enableEdit,
        onOpenSharedCourse,
        setStageId,
        setCourseId,
        setAddingTo,
        showFieldError,
        guardAction,
        setGuardAction,
        setDeleteId,
        edit,
        stages,
        stage,
        addTarget,
        selected,
        selectedIndex,
        catalog,
        displayName,
        detailId,
        detailKey,
        setAttempt,
        detail,
        selectedContent,
        used,
        fields,
        pending,
        maxOrder,
        candidates,
        issue,
        invalidSelection,
        deleteTarget,
        deleteDependents,
        courseName,
        issueText,
        guard,
        clearPending,
        changeFields,
        applyArrangement,
        changeStageLevel,
        updateReference,
        addStage,
        removeStage,
        confirmDelete,
    };
}
