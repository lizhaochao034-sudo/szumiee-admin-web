// 课程与独立章节的基本信息表单。空白新课进入时不显示必填错误。
import { useId, type ReactNode } from 'react';
import { Input } from 'antd';
import { reportLabel } from '../learning-data/reportLabel';
import { AdminSelect } from '../../shared/AdminSelect';
import { sharedCourseLevels } from '../learning-data/sharedCourseRepository';
import type { CourseDraft, DraftChapter } from './courseDraftRows';

type Fields<T> = { value: T; disabled: boolean; change?: (patch: Partial<T>) => void };
// 基本信息与任务分组的展开状态由父页保留，返回章节列表时复用。
export function CourseInformation({
    value,
    disabled,
    change,
    affiliation,
    expanded,
    validate,
    onExpand,
}: Fields<CourseDraft> & {
    affiliation: ReactNode;
    expanded: boolean;
    validate: boolean;
    onExpand: (open: boolean) => void;
}) {
    const nameErrorId = useId();
    const nameError =
        validate && !value.name.trim()
            ? '请填写课程名称'
            : [...value.name].length > 120
              ? '课程名称不能超过 120 字'
              : '';
    return (
        <details open={expanded} onToggle={(e) => onExpand(e.currentTarget.open)} className="ce-basic">
            <summary>课程基本信息</summary>
            <div className="ce-fields ce-pair">
                <label>
                    <span className={change ? 'admin-required' : ''}>课程名称</span>
                    {change ? (
                        <>
                            <Input
                                aria-label="课程名称"
                                value={value.name}
                                maxLength={120}
                                aria-required="true"
                                aria-invalid={!!nameError}
                                aria-describedby={nameError ? nameErrorId : undefined}
                                disabled={disabled}
                                onChange={(e) => change({ name: e.target.value })}
                            />
                            {nameError && (
                                <span id={nameErrorId} role="alert">
                                    {nameError}
                                </span>
                            )}
                        </>
                    ) : (
                        <span>{value.name || '未命名课程'}</span>
                    )}
                </label>
                <label>
                    课程等级
                    {change ? (
                        <AdminSelect
                            aria-label="课程等级"
                            placeholder="选择课程等级"
                            value={value.level ?? undefined}
                            options={sharedCourseLevels.map((level) => ({ value: level, label: level }))}
                            disabled={disabled}
                            onChange={(level: string) => change({ level })}
                        />
                    ) : (
                        <span>{value.level ?? '—'}</span>
                    )}
                </label>
                <div className="ce-affiliation">
                    <span>所属路线</span>
                    {affiliation}
                </div>
                <label title="当前课程接口未提供汇报要求，试填仅供核对">
                    汇报要求
                    {change ? (
                        <AdminSelect<'none' | 'required'>
                            aria-label="汇报要求"
                            placeholder="未提供原值，仅供试填"
                            value={value.reportTrial}
                            disabled={disabled}
                            onChange={(reportTrial) => change({ reportTrial })}
                            options={[
                                { value: 'none', label: reportLabel(false) },
                                { value: 'required', label: reportLabel(true) },
                            ]}
                        />
                    ) : (
                        <span>{reportLabel()}</span>
                    )}
                </label>
                <label>
                    课程简介
                    {change ? (
                        <Input.TextArea
                            aria-label="课程简介"
                            value={value.description}
                            rows={3}
                            maxLength={2000}
                            disabled={disabled}
                            onChange={(e) => change({ description: e.target.value })}
                        />
                    ) : (
                        <span>{value.description || '暂无课程简介'}</span>
                    )}
                </label>
            </div>
        </details>
    );
}

// 查看时沿用标题中的章节名，编辑时关联名称错误。
export function ChapterInformation({ value, disabled, change }: Fields<DraftChapter>) {
    const nameErrorId = useId();
    if (!change) return value.description ? <p className="ce-copy">{value.description}</p> : null;
    return (
        <div className="ce-fields">
            <label>
                <span className="admin-required">章节名称</span>
                <Input
                    aria-label="章节名称"
                    value={value.name}
                    maxLength={120}
                    aria-required="true"
                    aria-invalid={!value.name.trim()}
                    aria-describedby={!value.name.trim() ? nameErrorId : undefined}
                    disabled={disabled}
                    onChange={(e) => change({ name: e.target.value })}
                />
                {!value.name.trim() && (
                    <span id={nameErrorId} role="alert">
                        请填写章节名称
                    </span>
                )}
            </label>
            <label>
                章节说明
                <Input.TextArea
                    aria-label="章节说明"
                    maxLength={2000}
                    disabled={disabled}
                    value={value.description ?? ''}
                    onChange={(e) => change({ description: e.target.value })}
                    autoSize={{ minRows: 2, maxRows: 6 }}
                />
            </label>
        </div>
    );
}
