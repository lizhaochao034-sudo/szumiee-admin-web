// 目录与详情共用一组视图入口。目录保留滚动位置和当前筛选。
import { PlusOutlined } from '@ant-design/icons';
import { Alert, Button, Spin } from 'antd';
import type { ReactNode } from 'react';
import type { CourseAvailability, SharedCourse } from '../learning-data/sharedCourseRepository';
import type { RouteRecord } from '../learning-data/types';
import { useAbortableQuery } from '../../shared/useAbortableQuery';
import SharedCourseCatalog from './SharedCourseCatalog';
import SharedCourseDetails from './SharedCourseDetails';
import { readCourse } from './courseSave';
import './catalog.css';

type Props = {
    courses?: SharedCourse[];
    catalogError?: string;
    retryCatalog: () => void;
    routes?: RouteRecord[];
    referencesError?: string;
    retryReferences: () => void;
    courseId?: string;
    chapterId?: string;
    startEditing: boolean;
    sourceRouteId?: string;
    onSelectCourse: (id?: string) => void;
    onSelectChapter: (id?: string) => void;
    onCreateCourse?: () => void;
    onAvailabilityChanged?: (saved: CourseAvailability[]) => void;

    canWriteCourseVersions: boolean;
    headerActions?: ReactNode;
    /** 编辑已有课程时的未保存状态与保存状态，供工作区做离开拦截。 */
    onEditingDirty?: (dirty: boolean) => void;
    onEditingSaving?: (saving: boolean) => void;
};

// 根据工作区选中项切换课程列表、详情与新建表单。
export default function CourseLibrary(props: Props) {
    const {
        courses,
        catalogError,
        retryCatalog,
        routes,
        referencesError,
        retryReferences,
        courseId,
        onSelectCourse,
        onCreateCourse,
        headerActions,
    } = props;
    const { result, retry } = useAbortableQuery(courseId, readCourse);
    return (
        <>
            {courseId ? (
                result?.value ? (
                    <SharedCourseDetails
                        key={courseId}
                        initial={result.value}
                        canWrite={props.canWriteCourseVersions}
                        startEditing={props.startEditing}
                        routes={routes}
                        referencesError={referencesError}
                        retryReferences={retryReferences}
                        headerActions={headerActions}
                        chapterId={props.chapterId}
                        onSelectChapter={props.onSelectChapter}
                        fromRoute={!!props.sourceRouteId}
                        onCancel={() => onSelectCourse()}
                        onDirty={props.onEditingDirty}
                        onSaving={props.onEditingSaving}
                    />
                ) : (
                    <section className="cl-page">
                        <header className="cl-heading">
                            <h1>课程详情</h1>
                            {headerActions}
                        </header>
                        {result?.error ? (
                            <Alert type="error" title={result.error} action={<Button onClick={retry}>重试</Button>} />
                        ) : (
                            <Spin />
                        )}
                    </section>
                )
            ) : null}
            <section className="cl-page" hidden={!!courseId} aria-label="课程库">
                <header className="cl-heading">
                    <h1>课程库</h1>
                    <div className="cl-actions">
                        <Button
                            type="primary"
                            icon={<PlusOutlined aria-hidden />}
                            data-learning-primary
                            disabled={!onCreateCourse}
                            onClick={onCreateCourse}
                        >
                            新建课程
                        </Button>
                        {headerActions}
                    </div>
                </header>
                {!courseId && catalogError && (
                    <Alert
                        type="error"
                        title={catalogError}
                        action={<Button onClick={retryCatalog}>重试课程目录</Button>}
                    />
                )}
                {courses ? (
                    <SharedCourseCatalog
                        hidden={!!courseId}
                        courses={courses}
                        routes={routes}
                        referencesError={referencesError}
                        retryReferences={retryReferences}
                        onSelectCourse={onSelectCourse}
                        onAvailabilityChanged={props.onAvailabilityChanged}
                    />
                ) : (
                    !courseId && !catalogError && <Spin />
                )}
            </section>
        </>
    );
}
