/**
 * @fileoverview 共享路线的管理工作区：切换路线、编辑服务端草稿、维护适用名单并发布版本。
 *
 * 详情与写操作全部走 ../learning-data/sharedRoutePublication.ts 的接口（读取名单、保存名单、
 * 发布路线），写入后以服务端返回的规范草稿作为编辑基线。写入入口由外层传入的
 * sharedDraftActions 决定，缺席时整个工作区只读；路线编排复用 RouteArrangement。
 */

import { useId } from 'react';
import { AdminModal } from '../../shared/AdminModal';
import { useAdminConfirm } from '../../shared/useAdminConfirm';
import { PlusOutlined, DeleteOutlined } from '@ant-design/icons';
import { RouteSwitcher } from './RouteSwitcher';
import { Alert, Button, Empty, Spin, Typography } from 'antd';
import { sharedCoursePeriod } from '../learning-data/sharedCourseRepository';
import NewStandaloneCourse from '../course-library/NewStandaloneCourse';
import RouteArrangement from './RouteArrangement';
import SharedRouteRecipientsDialog from './SharedRouteRecipientsDialog';
import CreateRouteDialog from './RouteDraftDialog';
import { SharedPublishDialog } from './SharedRoutePublishDialog';
import LearningPageHeader from '../../shared/LearningPageHeader';
import RouteWorkflow from './RouteWorkflow';
import './route-management.css';
import { type SharedRouteManagementProps } from './routeManagement/model';
import { useSharedRouteManagement } from './hooks/useSharedRouteManagement';

const { Text, Title } = Typography;

/**
 * 管理共享路线的草稿、编排与发布。
 *
 * 路线摘要用于列表导航；首次选中仅有摘要的路线时，调用方须同步置位 detailPending，并在
 * 详情加载成功后把完整内容合入 snapshot，否则编辑与发布入口都保持禁用。创建与保存
 * 都以服务端返回的规范草稿作为新的编辑基线，发布则依赖打开确认框时记下的草稿更新时间与名单版本。
 *
 * @param props 路线列表与课程摘要、写入接口、导航回调及详情加载状态。
 */
export default function SharedRouteManagement(props: SharedRouteManagementProps) {
    const confirmAction = useAdminConfirm();
    const {
        snapshot,
        newCourseActions,
        headerActions,
        sharedDraftActions,
        canCreateCourse,
        onOpenSharedCourse,
        onEditSharedCourse,
        detailPending,
        detailError,
        retryDetail,
        loadRoute,
        loadCourse,
        createOpen,
        setCreateOpen,
        createError,
        setNewCourse,
        setCourseDirty,
        setCourseSaving,
        createdCourses,
        courseSelection,
        arrangementPending,
        setArrangementPending,
        arrangement,
        workflow,
        setWorkflow,
        canCreate,
        editor,
        preview,
        setPreview,
        operation,
        notice,
        setNotice,
        rosterRouteId,
        setRosterRouteId,
        sharedRelease,
        setSharedRelease,
        setRecipientResult,
        setRecipientReload,
        dirty,
        busy,
        submitLock,
        activeRoute,
        activeDetailReady,
        canEdit,
        displayed,
        displayedId,
        creation,
        pending,
        newCourse,
        targetStage,
        creatingHere,
        closeCourse,
        cancelCourse,
        recipientState,
        live,
        publishStamp,
        latestDraft,
        staleEditor,
        savedChanges,
        referenceChanged,
        versionNotes,
        publishBlock,
        canPublish,
        nameMissing,
        selectRoute,
        openCreate,
        switchEditor,
        exitEditor,
        edit,
        confirmSharedPublish,
        adoptNewCourse,
        saveDraft,
        writeShared,
    } = useSharedRouteManagement(props);
    const versionNoteId = useId();
    const showVersions = canPublish && activeDetailReady && !staleEditor && referenceChanged;
    const rosterOpen = !!rosterRouteId && rosterRouteId === displayedId;
    const canArchive =
        canCreate &&
        !!publishStamp &&
        !editor &&
        !arrangementPending &&
        ['draft', 'active', 'published'].includes(activeRoute?.databaseStatus ?? '');
    return (
        <>
            {creatingHere && newCourse && targetStage && !props.hidden && (
                <section className="lr-route-create">
                    <LearningPageHeader title="新建课程" actions={newCourseActions?.(cancelCourse)} />
                    <NewStandaloneCourse
                        key={newCourse.stageId}
                        origin={{
                            routeId: newCourse.routeId,
                            stageId: newCourse.stageId,
                            level: targetStage.level,
                            publish: adoptNewCourse,
                        }}
                        onDirty={setCourseDirty}
                        onSaving={setCourseSaving}
                        onCancel={cancelCourse}
                        onSaved={(_, notice) => closeCourse(notice)}
                    />
                </section>
            )}
            <section
                className={
                    'learning-routes ' +
                    (rosterOpen ? 'lr-members-open' : creatingHere || props.hidden ? '' : 'learning-routes--fixed')
                }
                aria-label="路线管理"
                hidden={Boolean(creatingHere) || props.hidden}
            >
                <LearningPageHeader
                    title="学习路线"
                    actions={headerActions}
                    className="lr-header"
                    actionsClassName="lr-header-actions"
                />
                <div className="lr-toolbar">
                    <nav className="lr-route-switcher" aria-label="具体学习路线">
                        <RouteSwitcher
                            items={snapshot.routes.map((route) => ({
                                value: route.route_id,
                                label:
                                    (editor?.id === route.route_id
                                        ? editor.content.name
                                        : route.draft?.name || route.published?.name) || '未命名路线',
                            }))}
                            active={displayedId}
                            draft={editor?.content.name || '新路线草稿'}
                            disabled={busy}
                            onSelect={selectRoute}
                        />
                        <div className="lr-operations">
                            <Button
                                className="lr-new-route"
                                icon={<PlusOutlined aria-hidden />}
                                disabled={!canCreate || busy}
                                aria-label="添加路线"
                                title="添加路线"
                                onClick={openCreate}
                            >
                                添加路线
                            </Button>
                            {displayedId && (
                                <Button
                                    danger
                                    icon={<DeleteOutlined aria-hidden />}
                                    disabled={busy || !activeDetailReady || !canArchive}
                                    onClick={() => setWorkflow({ id: displayedId })}
                                >
                                    删除路线
                                </Button>
                            )}
                        </div>
                    </nav>
                    {displayed && (
                        <div className="lr-tools">
                            {displayedId && (
                                <Button
                                    className="lr-open-members"
                                    type="primary"
                                    disabled={busy}
                                    onClick={() => setRosterRouteId(displayedId)}
                                >
                                    适用成员
                                    {recipientState?.value ? ' · ' + recipientState.value.students.length + '人' : ''}
                                </Button>
                            )}
                            {editor ? (
                                <>
                                    <Button autoInsertSpace={false} danger disabled={busy} onClick={exitEditor}>
                                        退出
                                    </Button>
                                    <Button
                                        type="primary"
                                        loading={operation === 'draft'}
                                        disabled={
                                            busy ||
                                            !activeDetailReady ||
                                            staleEditor ||
                                            (!dirty && !arrangementPending && !referenceChanged)
                                        }
                                        aria-describedby={showVersions ? versionNoteId : undefined}
                                        onClick={saveDraft}
                                    >
                                        保存草稿
                                    </Button>
                                </>
                            ) : (
                                <Button
                                    data-learning-primary=""
                                    type="primary"
                                    disabled={!canEdit || busy}
                                    onClick={() => switchEditor(activeRoute)}
                                >
                                    编辑路线
                                </Button>
                            )}
                            {recipientState?.value && (
                                <span className="lr-draft-state" aria-live="polite">
                                    {savedChanges ? '已发布 · 草稿待发布' : live ? '已发布' : '未发布'}
                                </span>
                            )}
                            {canPublish && (
                                <Button
                                    autoInsertSpace={false}
                                    type="default"
                                    aria-label={live ? '重新发布' : '发布'}
                                    aria-busy={operation === 'publish'}
                                    loading={operation === 'publish'}
                                    aria-describedby={showVersions ? versionNoteId : undefined}
                                    disabled={busy || Boolean(publishBlock)}
                                    title={publishBlock}
                                    onClick={() => {
                                        if (
                                            displayedId &&
                                            publishStamp &&
                                            recipientState?.value &&
                                            !publishBlock &&
                                            !submitLock.current
                                        ) {
                                            setSharedRelease({
                                                id: displayedId,
                                                stamp: publishStamp,
                                                revision: recipientState.value.revision,
                                                count: recipientState.value.students.length,
                                            });
                                        }
                                    }}
                                >
                                    {live ? '重新发布' : '发布'}
                                </Button>
                            )}
                        </div>
                    )}
                </div>
                {workflow && workflow.id === displayedId && displayed && canCreate && (
                    <RouteWorkflow
                        key={`archive-${displayedId}`}
                        id={displayedId}
                        route={displayed}
                        count={recipientState?.value?.students.length}
                        stamp={publishStamp}
                        onArchived={(id) => {
                            setWorkflow(undefined);
                            props.onArchived?.(id);
                        }}
                        close={() => setWorkflow(undefined)}
                    />
                )}
                {showVersions && (
                    <div id={versionNoteId} className="lr-version-note" role="status">
                        <strong>发布前需核对课程版本并保存路线草稿。</strong>
                        {versionNotes.join('；')}。
                    </div>
                )}
                {notice && <Alert showIcon type={notice.type} title={notice.text} />}
                {staleEditor && (
                    <Alert
                        showIcon
                        type="warning"
                        title="服务端草稿已更新。请核对后退出并重新编辑。"
                        action={
                            latestDraft?.draft && (
                                <Button
                                    size="small"
                                    onClick={() => {
                                        if (latestDraft.draft)
                                            setPreview({ title: '服务端最新草稿', content: latestDraft.draft });
                                    }}
                                >
                                    查看服务端草稿
                                </Button>
                            )
                        }
                    />
                )}
                {recipientState?.error && (
                    <Alert
                        showIcon
                        type="warning"
                        title={recipientState.error}
                        action={
                            <Button
                                size="small"
                                onClick={() => {
                                    setRecipientResult(undefined);
                                    setRecipientReload((value) => value + 1);
                                }}
                            >
                                重新读取
                            </Button>
                        }
                    />
                )}
                {nameMissing && <Alert type="error" showIcon title="无法保存草稿" description="请填写路线名称。" />}
                {detailError ? (
                    <Alert
                        showIcon
                        type="error"
                        title={detailError}
                        action={
                            retryDetail && (
                                <Button size="small" onClick={retryDetail}>
                                    重试
                                </Button>
                            )
                        }
                    />
                ) : detailPending ? (
                    <div className="lr-empty" role="status">
                        <Spin /> 正在加载路线详情…
                    </div>
                ) : displayed ? (
                    <RouteArrangement
                        ref={arrangement}
                        onPendingChange={setArrangementPending}
                        key={displayedId}
                        viewRouteId={displayedId}
                        hidden={props.hidden}
                        content={displayed}
                        courses={[
                            ...snapshot.courses.filter(
                                (course) => !createdCourses.some((created) => created.course_id === course.course_id),
                            ),
                            ...createdCourses,
                        ]}
                        requestedSelection={courseSelection}
                        edit={editor ? edit : undefined}
                        readOnly={!canEdit && !editor}
                        disabled={busy}
                        loadCourse={loadCourse}
                        onCreateCourse={
                            canEdit && displayedId && canCreateCourse && displayed.period === sharedCoursePeriod
                                ? (stageId, resume) => {
                                      if (pending?.courseId) {
                                          const previous = pending.courseId;
                                          const added = displayed.stages.some((stage) =>
                                              stage.courses.some((item) => item.course_id === previous),
                                          );
                                          if (added) creation.finish();
                                      }
                                      if (!editor) switchEditor(activeRoute);
                                      setNewCourse({ routeId: displayedId, stageId, resume });
                                  }
                                : undefined
                        }
                        enableEdit={canEdit && !editor && activeRoute ? () => switchEditor(activeRoute) : undefined}
                        onOpenSharedCourse={
                            displayedId && onOpenSharedCourse
                                ? (courseId) => onOpenSharedCourse({ courseId, routeId: displayedId })
                                : undefined
                        }
                        onEditSharedCourse={
                            displayedId && onEditSharedCourse
                                ? (courseId) => onEditSharedCourse({ courseId, routeId: displayedId })
                                : undefined
                        }
                    />
                ) : (
                    <div className="lr-empty">
                        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无学习路线">
                            <Button type="primary" disabled={!canCreate || busy} onClick={openCreate}>
                                新建路线
                            </Button>
                        </Empty>
                    </div>
                )}
                {rosterRouteId && rosterRouteId === displayedId && (
                    <SharedRouteRecipientsDialog
                        key={`recipients-${rosterRouteId}`}
                        canWrite={canCreate}
                        routeId={rosterRouteId}
                        routeName={displayed?.name ?? ''}
                        onClose={() => {
                            setRosterRouteId(undefined);
                            requestAnimationFrame(() =>
                                document
                                    .querySelector<HTMLButtonElement>('.lr-open-members')
                                    ?.focus({ preventScroll: true }),
                            );
                        }}
                        onRead={(value, message) => {
                            setRecipientResult({ id: rosterRouteId, value });
                            if (message) setNotice({ type: 'success', text: message });
                        }}
                    />
                )}
                {canPublish && sharedRelease && sharedRelease.id === displayedId && displayed && (
                    <SharedPublishDialog
                        live={live}
                        busy={busy}
                        blocked={Boolean(publishBlock)}
                        route={displayed}
                        count={sharedRelease.count}
                        close={() => setSharedRelease(undefined)}
                        confirm={() => void confirmSharedPublish()}
                    />
                )}
                {sharedDraftActions && createOpen && (
                    <CreateRouteDialog
                        routes={snapshot.routes}
                        busy={busy}
                        fixedPeriod={sharedCoursePeriod}
                        loadSource={loadRoute}
                        serverError={createError}
                        close={() => setCreateOpen(false)}
                        create={async (next) => {
                            if (dirty && !(await confirmAction('当前路线有未保存的修改。放弃修改并创建新路线？')))
                                return;
                            void writeShared('create', () => sharedDraftActions.create(next));
                        }}
                    />
                )}
                <AdminModal
                    open={preview !== null}
                    title={preview?.title}
                    onCancel={() => setPreview(null)}
                    footer={<Button onClick={() => setPreview(null)}>关闭</Button>}
                    width={960}
                    destroyOnHidden
                >
                    {preview && (
                        <div className="learning-routes lr-preview">
                            <div>
                                <Title level={4}>{preview.content.name || '未命名路线'}</Title>
                                <Text type="secondary">{preview.content.period || '未设置期次'}</Text>
                                {preview.content.description && (
                                    <div className="lr-description">{preview.content.description}</div>
                                )}
                            </div>
                            <RouteArrangement
                                key={preview.title}
                                content={preview.content}
                                courses={snapshot.courses}
                                readOnly
                                loadCourse={loadCourse}
                            />
                        </div>
                    )}
                </AdminModal>
            </section>
        </>
    );
}
