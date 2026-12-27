// 在独立草稿中增删和排序章节，应用后由课程编辑器统一保存。
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { sharedCourseLimits } from '../learning-data/sharedCourseRepository';
// 排序、名称与删除先保留在弹窗副本中，应用时一次回传课程草稿。
import { useLocalDraft } from '../../shared/AdminDraftScope';
import { Button, Checkbox, Input } from 'antd';
import { useRef, useState } from 'react';
import { AdminModal } from '../../shared/AdminModal';
import { useAdminConfirm } from '../../shared/useAdminConfirm';
import { useRowOrder } from '../../shared/useRowOrder';
import { focusInvalid } from '../../shared/focusInvalid';
import { blankChapter } from './courseDraftRows';
import type { DraftChapter } from './courseDraftRows';

// 只在打开时建立一次编辑副本。
export default function ManageChapters({
    initial,
    apply,
    close,
}: {
    initial: DraftChapter[];
    apply: (rows: DraftChapter[]) => void;
    close: () => void;
}) {
    const [rows, setRows] = useState(initial);
    const [selected, select] = useState<string[]>([]);
    const [checked, setChecked] = useState(false);
    const [touched, setTouched] = useState<Set<string>>(() => new Set());
    const invalid = (row: DraftChapter) => (checked || touched.has(row.key)) && !row.name.trim();
    const root = useRef<HTMLDivElement>(null);
    const ask = useAdminConfirm();
    const order = useRowOrder(rows, setRows, false);
    const changed =
        rows.length !== initial.length || rows.some((r, i) => r.key !== initial[i]?.key || r.name !== initial[i]?.name);
    useLocalDraft(changed);
    async function cancel() {
        if (!changed || (await ask('放弃未应用的章节修改？'))) close();
    }
    async function remove() {
        const removed = rows.filter((row) => selected.includes(row.key));
        const tasks = removed.reduce((n, row) => n + row.tasks.length, 0);
        if (
            await ask('删除所选 ' + removed.length + ' 章？', '确认删除', {
                content: '将一并移除 ' + tasks + ' 项任务及章内资料关联。资料库原件将保留。',
            })
        ) {
            setRows(rows.filter((r) => !selected.includes(r.key)));
            select([]);
        }
    }
    return (
        <AdminModal
            open
            width={760}
            footer={(_, { OkBtn, CancelBtn }) => (
                <div className="admin-save-bar ce-manage-footer">
                    <span>已选 {selected.length} 章</span>
                    <div className="ce-tools">
                        <CancelBtn />
                        <OkBtn />
                    </div>
                </div>
            )}
            title="管理章节"
            destroyOnHidden
            onCancel={cancel}
            cancelText="取消"
            okText="应用修改"
            okButtonProps={{ disabled: !changed }}
            onOk={() => {
                if (rows.some((row) => !row.name.trim())) {
                    setChecked(true);
                    requestAnimationFrame(() => focusInvalid(root.current));
                } else apply(rows);
            }}
        >
            <div ref={root} className="ce-manage">
                <div className="admin-save-bar">
                    <span>共 {rows.length} 章</span>
                    <div className="admin-row-tools">
                        <Button
                            icon={<PlusOutlined aria-hidden />}
                            disabled={rows.length >= sharedCourseLimits.chapters}
                            onClick={() => {
                                setRows([...rows, blankChapter()]);
                                requestAnimationFrame(() =>
                                    root.current
                                        ?.querySelector<HTMLInputElement>('tbody tr:last-child input[type=text]')
                                        ?.focus(),
                                );
                            }}
                        >
                            添加章节
                        </Button>
                        <Button
                            icon={<DeleteOutlined aria-hidden />}
                            disabled={!selected.length}
                            data-admin-remove
                            danger
                            onClick={remove}
                        >
                            删除章节
                        </Button>
                    </div>
                </div>
                <div className="admin-edit-scroll">
                    <table className="admin-edit-table" aria-label="章节排序">
                        <thead>
                            <tr>
                                <th style={{ width: 44 }}>
                                    <Checkbox
                                        aria-label="全选章节"
                                        disabled={!rows.length}
                                        checked={!!rows.length && selected.length === rows.length}
                                        indeterminate={!!selected.length && selected.length < rows.length}
                                        onChange={(e) => select(e.target.checked ? rows.map((r) => r.key) : [])}
                                    />
                                </th>
                                <th style={{ width: 48 }}>序号</th>
                                <th className="admin-required" style={{ textAlign: 'left' }}>
                                    章节名称
                                </th>
                                <th style={{ width: 74 }}>任务数</th>
                                <th style={{ width: 74 }}>排序</th>
                            </tr>
                        </thead>
                        <tbody data-sort-list="">
                            {rows.map((row, i) => (
                                <tr key={row.key} {...order.marker(row.key)}>
                                    <td>
                                        <Checkbox
                                            aria-label={'勾选第 ' + (i + 1) + ' 章'}
                                            checked={selected.includes(row.key)}
                                            onChange={(e) =>
                                                select(
                                                    e.target.checked
                                                        ? [...selected, row.key]
                                                        : selected.filter((k) => k !== row.key),
                                                )
                                            }
                                        />
                                    </td>
                                    <td>
                                        <span className="ce-chapter-number">{String(i + 1).padStart(2, '0')}</span>
                                    </td>
                                    <td>
                                        <Input
                                            aria-required="true"
                                            maxLength={sharedCourseLimits.name}
                                            aria-label={'章节名称 ' + (i + 1)}
                                            aria-invalid={invalid(row)}
                                            aria-describedby={invalid(row) ? 'ce-error-' + row.key : undefined}
                                            value={row.name}
                                            onChange={(e) => {
                                                setTouched((prev) => new Set(prev).add(row.key));
                                                setRows(
                                                    rows.map((r) => (r === row ? { ...r, name: e.target.value } : r)),
                                                );
                                            }}
                                        />
                                        {invalid(row) && (
                                            <div id={'ce-error-' + row.key} role="alert">
                                                请填写章节名称
                                            </div>
                                        )}
                                    </td>
                                    <td>
                                        <small>{row.tasks.length} 项任务</small>
                                    </td>
                                    <td>
                                        <Button
                                            type="text"
                                            className="admin-grip"
                                            aria-label={'拖动第 ' + (i + 1) + ' 章排序'}
                                            title="拖动或使用上下方向键排序"
                                            {...order.grip(row.key)}
                                        >
                                            ⠿
                                        </Button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>
        </AdminModal>
    );
}
