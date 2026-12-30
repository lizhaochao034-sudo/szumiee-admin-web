// 折叠不卸载编辑项。切换查看和编辑时重新初始化，普通输入不会改写手动开合状态。
import { DownOutlined, UpOutlined } from '@ant-design/icons';
import { Button } from 'antd';
import { useState, type ReactNode, type Dispatch, type SetStateAction } from 'react';

// 进入子页会卸载分组时，由原页面保留手动展开状态。
export type FoldState = [Record<string, boolean>, Dispatch<SetStateAction<Record<string, boolean>>>];

// 按对象标识保存例外状态，新行采用当前模式的默认状态。
export function AdminCollapseGroup({
    items,
    defaultExpanded,
    title,
    hint,
    single,
    state,
}: {
    state?: FoldState;
    items: { id: string; title: ReactNode; hint?: string; body: ReactNode }[];
    defaultExpanded: boolean;
    single?: boolean;
    title: string;
    hint?: ReactNode;
}) {
    const local = useState<Record<string, boolean>>({});
    const [overrides, setOverrides] = state ?? local;
    const all = items.every((i) => overrides[i.id] ?? defaultExpanded);
    return (
        <section aria-label={title}>
            {!single && (
                <div className="admin-fold-head">
                    <h3>
                        {title}
                        {hint && <small>{hint}</small>}
                    </h3>
                    {!!items.length && (
                        <Button
                            type="text"
                            aria-label={all ? '全部收起' : '全部展开'}
                            aria-expanded={all}
                            icon={all ? <UpOutlined /> : <DownOutlined />}
                            onClick={() => setOverrides(Object.fromEntries(items.map((i) => [i.id, !all])))}
                        />
                    )}
                </div>
            )}
            {items.map((item) => (
                <details
                    key={item.id}
                    className="admin-fold-item"
                    data-section={item.id}
                    open={overrides[item.id] ?? defaultExpanded}
                    onToggle={(e) => {
                        const value = e.currentTarget.open;
                        setOverrides((prev) =>
                            (prev[item.id] ?? defaultExpanded) === value ? prev : { ...prev, [item.id]: value },
                        );
                    }}
                >
                    <summary>
                        {item.title}
                        {item.hint && <small>{item.hint}</small>}
                    </summary>
                    {item.body}
                </details>
            ))}
        </section>
    );
}
