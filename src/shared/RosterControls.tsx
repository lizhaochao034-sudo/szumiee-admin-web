// 名单表头筛选和可单独取消的条件。筛选值及分页由调用页面管理。
import { FilterOutlined } from '@ant-design/icons';
import { Popover } from 'antd';
import type { ReactNode } from 'react';

// 表头使用真实按钮，焦点与启用状态均可识别。
export function ColumnFilter({ label, active, children }: { label: string; active: boolean; children: ReactNode }) {
    return (
        <Popover trigger="click" content={children}>
            <button type="button" className="member-column-filter" aria-label={label + '筛选'} aria-pressed={active}>
                <span>{label}</span>
                <FilterOutlined aria-hidden="true" />
            </button>
        </Popover>
    );
}

// 每个条件的移除动作沿用原页面的查询及勾选重置规则。
export function FilterChips({
    items,
    separator = '：',
}: {
    items: [string, string | undefined, () => void][];
    separator?: string;
}) {
    const active = items.filter(([, value]) => value);
    if (!active.length) return null;
    return (
        <div className="roster-chips" role="group" aria-label="当前筛选条件">
            {active.map(([label, value, remove]) => (
                <button
                    type="button"
                    key={label + ':' + value}
                    onClick={remove}
                    aria-label={'移除筛选：' + label}
                    title={value}
                >
                    {separator ? (
                        <span>
                            {label}
                            {separator}
                            {value}
                        </span>
                    ) : (
                        <span className="admin-related-fields">
                            <span>{label}</span>
                            <span>{value}</span>
                        </span>
                    )}{' '}
                    ×
                </button>
            ))}
        </div>
    );
}
