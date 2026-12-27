// 以课程标识多选，搜索和新建返回都保留其他选项。已有的路线课程不能重复添加。
import { Button, Checkbox, Empty } from 'antd';
import { useState } from 'react';
import { AdminModal } from '../../../shared/AdminModal';
import { AdminSearchInput } from '../../../shared/AdminSearchInput';
import { useLocalDraft } from '../../../shared/AdminDraftScope';
import { useCourseFacts } from '../../learning-data/useCourseFacts';
import type { CourseRecord, CourseRef } from '../../learning-data/types';

type PickerProps = {
    target: string;
    courses: CourseRecord[];
    used: Set<string>;
    remaining: number;
    create?: (resume: (id?: string) => void) => void;
    cancel: () => void;
    add: (refs: CourseRef[]) => void;
};

// 名称、等级、章数和任务数均来自课程本身。不会读取或修改已发布的路线。
export function SharedPicker({ target, courses, used, remaining, create, cancel, add }: PickerProps) {
    const [paused, setPaused] = useState(false);
    const [query, setQuery] = useState('');
    const [checked, setChecked] = useState<string[]>([]);
    const active = courses.filter((item) => item.databaseStatus === 'active' && item.databaseContent);
    const facts = useCourseFacts(paused ? [] : active.map((item) => item.course_id));
    const rows = active.filter((course) =>
        course.databaseContent!.name.toLowerCase().includes(query.toLowerCase().trim()),
    );
    const available = rows.map((row) => row.course_id).filter((id) => !used.has(id));
    const selected = available.filter((id) => checked.includes(id));
    const ready =
        !!checked.length &&
        checked.length <= remaining &&
        checked.every((id) => !used.has(id) && active.some((item) => item.course_id === id));
    useLocalDraft(!paused && checked.length > 0);
    if (paused) return null;
    return (
        <AdminModal
            open
            width={900}
            rootClassName="lr-pick"
            title="添加已有课程"
            cancelText="取消"
            okText="添加所选课程"
            okButtonProps={{ disabled: !ready }}
            onCancel={cancel}
            onOk={() => {
                if (ready) add(checked.map((course_id) => ({ course_id, prerequisite_id: null, version: 0 })));
            }}
        >
            <div className="lr-pick-head">
                <strong>{target}</strong>
                {create && (
                    <Button
                        onClick={() => {
                            setPaused(true);
                            create((id) => {
                                setPaused(false);
                                if (id) {
                                    setQuery('');
                                    setChecked((list) => [...new Set([...list, id])]);
                                }
                            });
                        }}
                    >
                        新建课程
                    </Button>
                )}
            </div>
            <AdminSearchInput value={query} onQuery={setQuery} aria-label="搜索课程名称" placeholder="搜索课程名称" />
            <div className="lr-pick-summary">
                <Checkbox
                    disabled={!available.length}
                    indeterminate={!!selected.length && selected.length !== available.length}
                    checked={!!available.length && available.length === selected.length}
                    onChange={(e) =>
                        setChecked(
                            e.target.checked
                                ? [...new Set([...checked, ...available])]
                                : checked.filter((id) => !available.includes(id)),
                        )
                    }
                >
                    全选搜索结果
                </Checkbox>
                <b>已选 {checked.length} 门</b>
            </div>
            {checked.length > remaining && <p role="alert">该阶段还可添加 {remaining} 门课程。</p>}
            {facts.error && <Button onClick={facts.retry}>重试读取课程统计</Button>}
            <div className="lr-pick-list">
                {rows.length ? (
                    <table aria-label="课程选择列表">
                        <thead>
                            <tr>
                                {['课程名称', '等级', '章节', '任务', '关联状态'].map((name) => (
                                    <th key={name}>{name}</th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map(({ course_id: id, databaseContent, catalogCounts }) => {
                                const info = facts.items[id];
                                const exists = used.has(id);
                                return (
                                    <tr key={id}>
                                        <td>
                                            <Checkbox
                                                disabled={exists}
                                                checked={checked.includes(id)}
                                                onChange={(e) =>
                                                    setChecked(
                                                        e.target.checked
                                                            ? [...checked, id]
                                                            : checked.filter((key) => id !== key),
                                                    )
                                                }
                                            >
                                                {databaseContent?.name}
                                            </Checkbox>
                                        </td>
                                        <td>{info?.level ?? databaseContent?.level ?? '—'}</td>
                                        <td>{info?.chapters ?? catalogCounts?.chapters ?? '—'} 章</td>
                                        <td>{info?.tasks ?? catalogCounts?.tasks ?? '—'} 项</td>
                                        <td>
                                            <span data-in-route={exists}>{exists ? '已在本路线' : '可复用'}</span>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                ) : (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无匹配的可用课程" />
                )}
            </div>
        </AdminModal>
    );
}
