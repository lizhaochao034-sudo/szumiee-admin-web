// 路线看板只编辑阶段和引用，点击标题打开课程，移除操作只修改本路线草稿。
import { useId } from 'react';
import { useCourseFacts } from '../learning-data/useCourseFacts';
import { AdminModal } from '../../shared/AdminModal';

import { STAGE_LEVELS } from '../learning-data/types';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { Alert, Button, Empty, Input, Space, Spin } from 'antd';
import { AdminSelect } from '../../shared/AdminSelect';
import { arrangementCount } from './course-arrangement';
import './route-arrangement.css';
import { Text } from './arrangement/RouteText';
import { keepArrangement, type ArrangementProps, stageName } from './arrangement/arrangementModel';
import { usePanelPosition } from '../../shared/adminViewSession';
import { useRouteArrangement } from './hooks/useRouteArrangement';
import { SharedPicker } from './dialogs/SharedPicker';

import { CourseDetail } from './arrangement/CourseDetail';

/**
 * 展示路线阶段、课程和章节，并提供草稿编排。
 * 共享模式可只传选课所需的目录摘要，章节只在选课后读取；本地模式展示固定版本。
 *
 * @param props 路线内容、课程目录、编辑与按需加载接口。
 * @returns 由阶段、课程和课程详情组成的编排界面。
 */
export default function RouteArrangement(props: ArrangementProps) {
    const {
        content,
        courses,
        disabled,
        readOnly,
        onCreateCourse,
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

        addStage,
        removeStage,
        confirmDelete,
    } = useRouteArrangement(props);
    const facts = useCourseFacts(
        props.hidden ? [] : (stage?.courses ?? []).filter((item) => item !== selected).map((item) => item.course_id),
    );
    function summary(item: (typeof stages)[number]['courses'][number]) {
        const chapters = item === selected ? selectedContent?.chapters : undefined;
        const counts = facts.items[item.course_id] ?? catalog.get(item.course_id)?.catalogCounts;
        const n = chapters?.length ?? counts?.chapters;
        const tasks = chapters?.reduce((sum, c) => sum + c.tasks.length, 0) ?? counts?.tasks;
        return (n ?? '—') + '章 · ' + (tasks ?? '—') + '项任务';
    }
    const errorId = useId();
    const stageInvalid = showFieldError && issue === 'stage';
    const orderInvalid = showFieldError && (issue === 'order' || issue === 'dependents');
    const routeId = props.viewRouteId;
    const stagePanel = usePanelPosition(routeId && 'stages:' + routeId);
    const coursePanel = usePanelPosition(routeId && 'courses:' + JSON.stringify([routeId, stage?.stage_id]));
    const detailPanel = usePanelPosition(
        routeId && 'detail:' + JSON.stringify([routeId, stage?.stage_id, selected?.course_id]),
        !detailId || !!detail,
    );

    return (
        <div className="lr-board">
            <section className="lr-panel">
                <h2 className="lr-colhead">阶段</h2>
                <div ref={stagePanel} className="lr-scroll" role="region" aria-label="学习阶段" tabIndex={0}>
                    {stages.length ? (
                        <div className="lr-choices" role="group" aria-label="选择阶段">
                            {stages.map((item) => (
                                <Button
                                    key={item.stage_id}
                                    aria-pressed={stage === item}
                                    title={stageName(item)}
                                    type="text"
                                    onClick={() => {
                                        if (stage !== item)
                                            guard(() => {
                                                setStageId(item.stage_id);
                                                setCourseId(null);
                                            });
                                    }}
                                >
                                    <span>{stageName(item)}</span>
                                    <span className="lr-choice-suffix">{item.courses.length} 门</span>
                                </Button>
                            ))}
                        </div>
                    ) : (
                        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无阶段" />
                    )}
                    {edit && (
                        <div className="lr-stage-edit">
                            {stage && (
                                <label>
                                    阶段等级
                                    <AdminSelect
                                        aria-label="阶段等级"
                                        value={stage.level}
                                        disabled={disabled}
                                        options={STAGE_LEVELS.map((level) => ({ value: level, label: level }))}
                                        onChange={changeStageLevel}
                                    />
                                </label>
                            )}
                            <Button
                                icon={<PlusOutlined aria-hidden />}
                                disabled={disabled || stages.length >= STAGE_LEVELS.length}
                                onClick={() => guard(addStage)}
                            >
                                新建阶段
                            </Button>
                            {stage && (
                                <Button
                                    icon={<DeleteOutlined aria-hidden />}
                                    danger
                                    disabled={disabled}
                                    onClick={() => guard(removeStage)}
                                >
                                    移除阶段
                                </Button>
                            )}
                        </div>
                    )}
                </div>
            </section>
            <section className="lr-panel">
                <h2 className="lr-colhead">课程 · {stage?.courses.length ?? 0}</h2>
                <div
                    ref={coursePanel}

                    className="lr-scroll"
                    role="region"
                    aria-label="阶段课程列表"
                    tabIndex={0}
                >
                    {stage?.courses.length ? (
                        <div className="lr-choices" role="group" aria-label="选择课程">
                            {stage.courses.map((item) => (
                                <Button
                                    key={item.course_id}
                                    type="text"
                                    aria-pressed={item === selected}
                                    title={displayName(item)}
                                    disabled={disabled}
                                    onClick={() => {
                                        if (item !== selected)
                                            guard((transform) => {
                                                const target = transform(content).stages.find((value) =>
                                                    value.courses.some((ref) => ref.course_id === item.course_id),
                                                );
                                                if (target) setStageId(target.stage_id);
                                                setCourseId(item.course_id);
                                            });
                                    }}
                                >
                                    <span>{displayName(item)}</span>
                                    <span className="lr-choice-suffix">{summary(item)}</span>
                                </Button>
                            ))}
                        </div>
                    ) : (
                        <Empty
                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                            description={stage ? '当前阶段暂无课程' : '请选择阶段'}
                        />
                    )}
                    {facts.error && (
                        <Button size="small" onClick={facts.retry}>
                            重试读取课程统计
                        </Button>
                    )}
                    {stage && edit && (
                        <div className="lr-course-additions">
                            {onCreateCourse && (
                                <Button
                                    type="default"
                                    icon={<PlusOutlined aria-hidden />}
                                    disabled={readOnly || disabled}
                                    onClick={() => guard(() => onCreateCourse?.(stage.stage_id))}
                                >
                                    新建课程
                                </Button>
                            )}
                            <Button
                                icon={<PlusOutlined aria-hidden />}
                                aria-label="添加已有课程"
                                disabled={readOnly || disabled}
                                onClick={() =>
                                    guard(() => {
                                        setAddingTo(stage.stage_id);
                                    })
                                }
                            >
                                添加已有课程
                            </Button>
                            <Button
                                icon={<DeleteOutlined aria-hidden />}
                                danger
                                disabled={disabled || !selected}
                                onClick={() => setDeleteId(selected?.course_id ?? null)}
                            >
                                移除课程
                            </Button>
                        </div>
                    )}
                </div>
            </section>
            <section className="lr-panel lr-detail">
                <div className="lr-detail-head">
                    <div>
                        <h2>
                            {selected && onOpenSharedCourse ? (
                                <Button
                                    type="text"
                                    role="link"
                                    className="lr-course-detail-link"
                                    title="查看课程详情"
                                    aria-label={'查看课程详情：' + displayName(selected)}
                                    onClick={() => guard(() => onOpenSharedCourse(selected.course_id))}
                                >
                                    {displayName(selected)}
                                </Button>
                            ) : selected ? (
                                displayName(selected)
                            ) : (
                                '课程章节'
                            )}
                        </h2>
                        {selected && <p>{summary(selected)}</p>}
                    </div>
                    {selected && edit && props.onEditSharedCourse && (
                        <Button
                            disabled={disabled}
                            onClick={() => guard(() => props.onEditSharedCourse?.(selected.course_id))}
                        >
                            编辑课程
                        </Button>
                    )}
                </div>
                <div ref={detailPanel} className="lr-scroll" role="region" aria-label="课程章节与详情" tabIndex={0}>
                    {selected && stage ? (
                        <div className="lr-course-detail">
                            {detailId && !detail && (
                                <div role="status">
                                    <Spin size="small" /> 正在加载课程详情…
                                </div>
                            )}
                            {detail?.error && (
                                <Alert
                                    type="error"
                                    showIcon
                                    title={detail.error}
                                    action={
                                        <Button size="small" onClick={() => setAttempt((value) => value + 1)}>
                                            重试
                                        </Button>
                                    }
                                />
                            )}
                            {!detailId && !selectedContent && <Alert type="error" showIcon title="课程内容不可用" />}
                            {edit && fields && (
                                <fieldset className="lr-course-arrangement">
                                    <legend>本路线安排</legend>
                                    <div className="lr-arrangement-controls">
                                        <div className="lr-select-field">
                                            <Text>阶段</Text>
                                            <AdminSelect
                                                aria-label="所在阶段"
                                                disabled={disabled}
                                                status={stageInvalid ? 'error' : undefined}
                                                aria-invalid={stageInvalid}
                                                aria-describedby={stageInvalid ? errorId : undefined}
                                                value={fields.stageId}
                                                options={stages.map((item) => ({
                                                    value: item.stage_id,
                                                    label: stageName(item),
                                                }))}
                                                onChange={(id) => {
                                                    const target = stages.find((item) => item.stage_id === id);
                                                    if (target)
                                                        changeFields({
                                                            ...fields,
                                                            stageId: id,
                                                            order: String(
                                                                id === stage.stage_id
                                                                    ? selectedIndex + 1
                                                                    : arrangementCount(target, selected.course_id),
                                                            ),
                                                        });
                                                }}
                                            />
                                        </div>
                                        <label className="lr-select-field">
                                            顺序
                                            <Input
                                                aria-label="课程顺序"
                                                className="lr-arrangement-order"
                                                type="number"
                                                inputMode="numeric"
                                                min={1}
                                                max={maxOrder}
                                                step={1}
                                                value={fields.order}
                                                disabled={disabled}
                                                status={orderInvalid ? 'error' : undefined}
                                                aria-invalid={orderInvalid}
                                                aria-describedby={orderInvalid ? errorId : undefined}
                                                onChange={(event) =>
                                                    changeFields({ ...fields, order: event.target.value })
                                                }
                                            />
                                        </label>

                                        <div className="lr-select-field">
                                            <Text>
                                                前置
                                                <small className="lr-reserved">（接口待接入，暂不可设置）</small>
                                            </Text>
                                            <AdminSelect
                                                aria-label="前置课程"
                                                disabled
                                                title="前置课程接口待接入，暂不可设置"
                                                aria-invalid={invalidSelection}
                                                aria-describedby={invalidSelection ? errorId : undefined}
                                                status={invalidSelection ? 'error' : undefined}
                                                value={fields.prerequisiteId ?? ''}
                                                options={[
                                                    { value: '', label: '无前置' },
                                                    ...candidates.map((item) => ({
                                                        value: item.course_id,
                                                        label: displayName(item),
                                                    })),
                                                    ...(invalidSelection && fields.prerequisiteId
                                                        ? [
                                                              {
                                                                  value: fields.prerequisiteId,
                                                                  label:
                                                                      courseName(fields.prerequisiteId) +
                                                                      '（位置无效）',
                                                                  disabled: true,
                                                              },
                                                          ]
                                                        : []),
                                                ]}
                                                onChange={(id) =>
                                                    changeFields({ ...fields, prerequisiteId: id || null })
                                                }
                                            />
                                        </div>

                                        <Button
                                            className="lr-arrangement-apply"
                                            disabled={disabled || !pending}
                                            onClick={() => {
                                                applyArrangement();
                                                if (issue === 'order' || issue === 'dependents')
                                                    detailPanel.current
                                                        ?.querySelector<HTMLInputElement>('.lr-arrangement-order')
                                                        ?.focus();
                                            }}
                                        >
                                            应用
                                        </Button>
                                    </div>
                                    {showFieldError && issueText && (
                                        <div id={errorId} role="alert">
                                            <Text type="danger">{issueText}</Text>
                                        </div>
                                    )}
                                    {!showFieldError && invalidSelection && (
                                        <Text id={errorId} type="warning">
                                            请调整顺序或更换前置课程。
                                        </Text>
                                    )}
                                </fieldset>
                            )}
                            {selectedContent && (
                                <CourseDetail
                                    key={detailKey ?? selected.course_id}
                                    courseId={selected.course_id}
                                    content={selectedContent}
                                    disabled={disabled}
                                />
                            )}
                        </div>
                    ) : (
                        <p className="lr-panel-empty">{stage ? '当前阶段暂无课程。' : '请选择阶段。'}</p>
                    )}
                </div>
            </section>
            {deleteTarget && (
                <AdminModal
                    open
                    title="移除课程"
                    cancelText="取消"
                    okText="确认移除"
                    okType="default"
                    okButtonProps={{ danger: true, disabled }}
                    onCancel={() => setDeleteId(null)}
                    onOk={() => confirmDelete(deleteTarget.course_id)}
                >
                    <p>
                        确定从当前路线草稿中移除「{displayName(deleteTarget)}
                        」吗？课程库中的原课程、其他路线和已发布版本不受影响。
                    </p>
                    {deleteDependents.length > 0 && (
                        <>
                            <p>确认后，以下课程指向该课程的前置关系将被清空：</p>
                            <ul>
                                {deleteDependents.map((item) => (
                                    <li key={item.course_id}>{displayName(item)}</li>
                                ))}
                            </ul>
                        </>
                    )}
                </AdminModal>
            )}
            {guardAction && (
                <AdminModal
                    open
                    title="课程安排尚未应用"
                    onCancel={() => setGuardAction(null)}
                    footer={
                        <Space wrap>
                            <Button onClick={() => setGuardAction(null)}>继续编辑</Button>
                            <Button
                                danger
                                onClick={() => {
                                    setGuardAction(null);
                                    clearPending();
                                    guardAction(keepArrangement);
                                }}
                            >
                                放弃调整
                            </Button>
                            <Button type="primary" disabled={disabled} onClick={() => applyArrangement(guardAction)}>
                                应用并继续
                            </Button>
                        </Space>
                    }
                >
                    <p>当前课程的阶段、顺序或前置设置尚未应用。请选择如何处理。</p>
                    {showFieldError && issueText && (
                        <div role="alert">
                            <Text type="danger">{issueText}</Text>
                        </div>
                    )}
                </AdminModal>
            )}
            {edit && addTarget && (
                <SharedPicker
                    key={addTarget.stage_id}
                    target={content.name + ' · ' + stageName(addTarget)}
                    courses={courses}
                    used={used}
                    remaining={100 - addTarget.courses.length}
                    create={onCreateCourse ? (resume) => onCreateCourse(addTarget.stage_id, resume) : undefined}
                    cancel={() => setAddingTo(null)}
                    add={(refs) => {
                        edit((value) => ({
                            ...value,
                            stages: value.stages.map((item) =>
                                item.stage_id === addTarget.stage_id
                                    ? { ...item, courses: [...item.courses, ...refs] }
                                    : item,
                            ),
                        }));
                        setStageId(addTarget.stage_id);
                        setCourseId(refs[0]!.course_id);
                        setAddingTo(null);
                    }}
                />
            )}
        </div>
    );
}
export type { RouteArrangementHandle } from './arrangement/arrangementModel';
