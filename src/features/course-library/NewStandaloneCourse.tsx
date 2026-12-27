// 新建与编辑使用同一张表单。异常刷新后只恢复本标签页已确认的建课标识。
import { Alert, Button, Spin } from 'antd';
import { useState } from 'react';
import { useAdminSession } from '../auth/session';
import { courseCreation } from '../learning-data/sharedCourseRepository';
import { useAbortableQuery } from '../../shared/useAbortableQuery';
import { readCourse, type Origin } from './courseSave';
import SharedCourseDetails from './SharedCourseDetails';

type Props = {
    origin?: Origin;
    onDirty: (dirty: boolean) => void;
    onSaving: (saving: boolean) => void;
    onCancel: () => void;
    onSaved: (id: string, notice: string) => void;
};

// 在新建入口恢复未完成的课程保存，避免重复建课。
export default function NewStandaloneCourse(props: Props) {
    const creation = courseCreation(useAdminSession().identity.id, props.origin?.routeId);
    const [pending] = useState(creation.pending);
    const recovered = pending?.stageId === props.origin?.stageId ? pending?.courseId : undefined;
    const { result, retry } = useAbortableQuery(recovered, readCourse);
    if (recovered && !result?.value)
        return result?.error ? (
            <Alert
                type="error"
                title={result.error}
                action={
                    <>
                        <Button onClick={retry}>重试</Button>
                        <Button onClick={props.onCancel}>取消</Button>
                    </>
                }
            />
        ) : (
            <Spin />
        );
    return (
        <SharedCourseDetails
            {...props}
            creating
            canWrite
            initial={result?.value}
            startEditing
            onCreated={(id) => {
                creation.finish();
                props.onSaved(id, '课程已保存');
            }}
        />
    );
}
