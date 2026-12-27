// 课程和单章共用任务表，按任务标识保留勾选、录入值和错误。
import { Checkbox, Input } from 'antd';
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
            hint={single ? undefined : '共 ' + chapters.length + ' 章 · ' + countTasks(chapters) + ' 项任务'}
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
                    title: single ? '本章任务' : title + '　' + (ch.name || '未命名章节'),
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
                                    label: '是否必做',
                                    width: 92,
                                    cell: (t, i) =>
                                        change ? (
                                            <Checkbox
                                                disabled={disabled}
                                                aria-label={label(i) + '是否必做'}
                                                indeterminate={t.requirement === null}
                                                checked={t.requirement === 'required'}
                                                onChange={(e) =>
                                                    update(t, {
                                                        requirement: e.target.checked ? 'required' : 'optional',
                                                    })
                                                }
                                            >
                                                {t.requirement === null ? '未设置' : ''}
                                            </Checkbox>
                                        ) : t.requirement === null ? (
                                            '未设置'
                                        ) : t.requirement === 'required' ? (
                                            '是'
                                        ) : (
                                            '否'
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
