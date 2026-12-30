// 课程和单章共用任务表，按任务标识保留勾选、录入值和错误。
import { Input } from 'antd';
import { AdminSelect } from '../../shared/AdminSelect';
import { chapterHeading } from './courseEditorModel';
import { TaskNature } from '../learning-data/LearningLabels';
import type { TaskRequirement } from '../learning-data/types';
import { AdminEditableTable } from '../../shared/AdminEditableTable';
import { AdminCollapseGroup, type FoldState } from '../../shared/AdminCollapseGroup';
import { emptyTask, invalidTime, newTask, countTasks, type DraftChapter, type DraftTask } from './courseDraftRows';

type Props = {
    chapters: DraftChapter[];
    startIndex?: number;
    single?: boolean;
    foldState?: FoldState;
    change?: (key: string, tasks: DraftTask[]) => void;
    disabled: boolean;
};

// 单章使用原章节序号，整课按展开状态呈现各章。
export function CourseTaskGroups({ chapters, startIndex = 0, single, change, disabled, foldState }: Props) {
    if (!chapters.length) return null;
    return (
        <AdminCollapseGroup
            key={change ? 'write' : 'read'}
            defaultExpanded={!!change || !!single}
            state={foldState}
            title={single ? '本章任务' : '章节任务'}
            hint={
                single ? undefined : (
                    <span className="learning-counts">
                        <span>共 {chapters.length} 章</span>
                        <span>{countTasks(chapters)} 项任务</span>
                    </span>
                )
            }
            items={chapters.map((ch, index) => {
                const title = '第 ' + (startIndex + index + 1) + ' 章';
                const update = (task: DraftTask, patch: Partial<DraftTask>) =>
                    change?.(
                        ch.key,
                        ch.tasks.map((t) => (t === task ? { ...t, ...patch } : t)),
                    );
                const label = (i: number) => title + ' 第 ' + (i + 1) + ' 项';
                return {
                    id: ch.key,
                    title: single ? (
                        '本章任务'
                    ) : (
                        <span className="admin-related-fields">
                            <span>{title}</span>
                            <span>{chapterHeading(ch.name)}</span>
                        </span>
                    ),
                    hint: ch.tasks.length + ' 项任务',
                    body: (
                        <AdminEditableTable<DraftTask>
                            label={title + '任务'}
                            itemName="任务"
                            rows={ch.tasks}
                            idOf={(t) => t.clientKey}
                            editing={
                                change
                                    ? {
                                          change: (rows) => change(ch.key, rows),
                                          limit: 200,
                                          sortable: true,
                                          disabled,
                                          create: () => newTask('', String(ch.tasks.length + 1)),
                                      }
                                    : undefined
                            }
                            columns={[
                                {
                                    label: '任务名称',
                                    width: '30%',
                                    align: 'left',
                                    required: true,
                                    cell: (t, i) => {
                                        const invalid = !emptyTask(t) && !t.name.trim();
                                        return change ? (
                                            <>
                                                <Input
                                                    aria-label={label(i) + '任务名称'}
                                                    data-focus-field=""
                                                    disabled={disabled}
                                                    value={t.name}
                                                    maxLength={120}
                                                    placeholder="请输入任务名称"
                                                    aria-required="true"
                                                    aria-invalid={invalid}
                                                    aria-describedby={invalid ? 'task-name-' + t.clientKey : undefined}
                                                    onChange={(e) => update(t, { name: e.target.value })}
                                                />
                                                {invalid && (
                                                    <div id={'task-name-' + t.clientKey} role="alert">
                                                        请填写任务名称
                                                    </div>
                                                )}
                                            </>
                                        ) : (
                                            t.name
                                        );
                                    },
                                },
                                {
                                    label: '预计完成时长',
                                    width: 140,
                                    required: true,
                                    cell: (t, i) => {
                                        const invalid = invalidTime(t);
                                        return change ? (
                                            <>
                                                <Input
                                                    aria-label={label(i) + '预计完成时长'}
                                                    disabled={disabled}
                                                    inputMode="numeric"
                                                    suffix="分钟"
                                                    aria-required="true"
                                                    placeholder={t.legacyNoTime ? '未填写' : ''}
                                                    aria-invalid={invalid}
                                                    aria-describedby={invalid ? 'task-time-' + t.clientKey : undefined}
                                                    value={t.minuteText ?? (t.estimated_minutes || '')}
                                                    onChange={(e) =>
                                                        update(t, {
                                                            minuteText: e.target.value,
                                                            estimated_minutes: Number(e.target.value),
                                                        })
                                                    }
                                                />
                                                {invalid && (
                                                    <div id={'task-time-' + t.clientKey} role="alert">
                                                        请填写 1–1440 的正整数
                                                    </div>
                                                )}
                                            </>
                                        ) : t.estimated_minutes ? (
                                            t.estimated_minutes + ' 分钟'
                                        ) : (
                                            '—'
                                        );
                                    },
                                },
                                {
                                    label: '任务性质',
                                    width: 106,
                                    cell: (t, i) =>
                                        change ? (
                                            <AdminSelect<TaskRequirement>
                                                className="ce-task-nature"
                                                aria-label={label(i) + '任务性质'}
                                                disabled={disabled}
                                                value={t.requirement ?? undefined}
                                                placeholder="未设置"
                                                options={[
                                                    { value: 'required', label: '必做' },
                                                    { value: 'optional', label: '选做' },
                                                ]}
                                                onChange={(requirement) => update(t, { requirement })}
                                            />
                                        ) : (
                                            <TaskNature value={t.requirement} />
                                        ),
                                },
                                {
                                    label: '任务说明',
                                    align: 'left',
                                    cell: (t, i) =>
                                        change ? (
                                            <Input
                                                aria-label={label(i) + '任务说明'}
                                                placeholder="选填"
                                                maxLength={2000}
                                                value={t.description ?? ''}
                                                disabled={disabled}
                                                onChange={(e) => update(t, { description: e.target.value || null })}
                                            />
                                        ) : (
                                            t.description || '—'
                                        ),
                                },
                            ]}
                        />
                    ),
                };
            })}
            single={single}
        />
    );
}
