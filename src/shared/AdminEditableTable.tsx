// 选择列、行号、键盘顺序和工具栏共用。领域字段和校验由调用方渲染。
import { Checkbox } from 'antd';
import { useRef, useState, type ReactNode } from 'react';
import { AdminTableActions } from './AdminDisplay';
import { useRowOrder } from './useRowOrder';
import { useAdminConfirm } from './useAdminConfirm';

type Column<T> = {
    align?: 'left' | 'center';
    required?: boolean;
    label: string;
    width?: number | string;
    cell: (item: T, index: number) => ReactNode;
};
type Editing<T> = {
    sortable?: boolean;
    disabled: boolean;
    limit: number;
    create: () => T;
    change: (next: T[]) => void;
};

// 提交和撤销由外层编辑会话管理，表格仅更新草稿。
export function AdminEditableTable<T>({
    rows,
    idOf,
    columns,
    label,
    itemName,
    editing,
    selection,
    scrollId,
}: {
    rows: T[];
    idOf: (row: T) => string;
    columns: Column<T>[];
    label: string;
    itemName: string;
    editing?: Editing<T>;
    // 名单导入有独立的工具栏和只读预检流程，由页面控制选中项。
    selection?: { keys: string[]; change: (keys: string[]) => void; disabled: boolean };
    scrollId?: string;
}) {
    const table = useRef<HTMLTableElement>(null);
    const [local, setLocal] = useState<string[]>([]);
    const selected = selection?.keys ?? local;
    const setSelected = selection?.change ?? setLocal;
    const selectable = selection ?? editing;
    const ask = useAdminConfirm();
    const keys = rows.map(idOf);
    const order = useRowOrder(
        rows.map((item) => ({ key: idOf(item), item })),
        (next) => editing?.change(next.map((entry) => entry.item)),
        !editing?.sortable || editing.disabled,
    );
    const picked = selected.filter((k) => keys.includes(k));
    function add() {
        if (!editing || editing.disabled || rows.length >= editing.limit) return;
        editing.change([...rows, editing.create()]);
        requestAnimationFrame(() =>
            table.current?.querySelector<HTMLElement>('tbody tr:last-child [data-focus-field]')?.focus(),
        );
    }
    async function remove() {
        if (!editing || editing.disabled || !picked.length) return;
        if (!(await ask('从当前草稿中删除所选 ' + picked.length + ' 项' + itemName + '？', '确认删除'))) return;
        editing.change(rows.filter((r) => !picked.includes(idOf(r))));
        setSelected([]);
    }
    return (
        <>
            {editing && (
                <AdminTableActions
                    label={itemName}
                    add={add}
                    remove={remove}
                    count={picked.length}
                    disabled={editing.disabled}
                    full={rows.length >= editing.limit}
                />
            )}
            <div id={scrollId} className="admin-edit-scroll">
                <table aria-label={label} className="admin-edit-table" ref={table}>
                    <thead>
                        <tr>
                            {selectable && (
                                <th style={{ width: 44 }}>
                                    <Checkbox
                                        aria-label={'全选' + itemName}
                                        disabled={selectable.disabled || !keys.length}
                                        checked={!!keys.length && keys.length === picked.length}
                                        indeterminate={!!picked.length && picked.length < keys.length}
                                        onChange={(e) => setSelected(e.target.checked ? keys : [])}
                                    />
                                </th>
                            )}
                            <th style={{ width: 52 }}>序号</th>
                            {columns.map((c) => (
                                <th
                                    key={c.label}
                                    style={{ width: c.width, textAlign: c.align }}
                                    className={editing && c.required ? 'admin-required' : undefined}
                                >
                                    {c.label}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((item, i) => {
                            const key = idOf(item);
                            return (
                                <tr
                                    key={key}
                                    {...(editing?.sortable && order.marker(key))}
                                    className={selectable && picked.includes(key) ? 'chosen' : undefined}
                                >
                                    {selectable && (
                                        <td>
                                            <Checkbox
                                                tabIndex={selection ? -1 : undefined}
                                                aria-label={
                                                    selection
                                                        ? '选择第' + (i + 1) + itemName
                                                        : '选择第 ' + (i + 1) + ' 项' + itemName
                                                }
                                                disabled={selectable.disabled}
                                                checked={picked.includes(key)}
                                                onChange={(e) =>
                                                    setSelected(
                                                        e.target.checked
                                                            ? [...picked, key]
                                                            : picked.filter((x) => x !== key),
                                                    )
                                                }
                                            />
                                        </td>
                                    )}
                                    <td>
                                        {editing?.sortable ? (
                                            <button
                                                type="button"
                                                className="admin-index-grip"
                                                {...order.grip(key)}
                                                aria-label={'拖动第 ' + (i + 1) + ' 项' + itemName + '排序'}
                                                disabled={editing.disabled || rows.length < 2}
                                                title="拖动序号或使用上下方向键排序"
                                            >
                                                {String(i + 1).padStart(2, '0')}
                                            </button>
                                        ) : (
                                            String(i + 1).padStart(2, '0')
                                        )}
                                    </td>
                                    {columns.map((c) => (
                                        <td key={c.label} style={{ textAlign: c.align }}>
                                            {c.cell(item, i)}
                                        </td>
                                    ))}
                                </tr>
                            );
                        })}
                        {!rows.length && (
                            <tr>
                                <td colSpan={columns.length + (selectable ? 2 : 1)}>
                                    {itemName === '任务' ? '本章暂无任务' : '暂无' + itemName}
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>
        </>
    );
}
