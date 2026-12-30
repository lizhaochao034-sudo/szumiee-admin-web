import { AdminSelect } from '../../shared/AdminSelect';
import { CheckOutlined } from '@ant-design/icons';
import { useRef, useState } from 'react';

type RouteOption = { value: string; label: string };
type Props = {
    items: RouteOption[];
    active: string | undefined;
    draft: string;
    disabled: boolean;
    onSelect: (id: string) => void;
};

// 名称保持可见，长名单通过同一个选择器查找，切换前交给外层处理草稿。
export function RouteSwitcher({ items, active, draft, disabled, onSelect }: Props) {
    const [open, setOpen] = useState(false);
    const control = useRef<React.ComponentRef<typeof AdminSelect>>(null);
    const name = items.find((item) => item.value === active)?.label ?? draft;
    return (
        <>
            <button
                className="lr-route-current"
                type="button"
                title={name}
                aria-pressed="true"
                aria-haspopup="listbox"
                disabled={disabled || !items.length}
                onClick={() => {
                    control.current?.focus();
                    setOpen(!open);
                }}
            >
                {name}
            </button>
            {/* 选择框只负责切换，当前路线始终由左侧按钮显示。 */}
            <AdminSelect<string>
                ref={control}
                className="lr-route-choice"
                classNames={{ popup: { root: 'lr-route-options' } }}
                aria-label="路线选择"
                placeholder={open && !disabled ? '搜索路线名称' : '路线选择'}
                notFoundContent="无匹配路线"
                value={null}
                options={items}
                open={open && !disabled}
                onOpenChange={setOpen}
                disabled={disabled || !items.length}
                virtual={false}
                showSearch={{ optionFilterProp: 'label' }}
                optionRender={({ label, value }) => (
                    <span
                        className="lr-route-option"
                        data-admin-selected={value === active}
                        aria-current={value === active ? 'true' : undefined}
                    >
                        <span>{label}</span>
                        {value === active && <CheckOutlined aria-hidden />}
                    </span>
                )}
                onChange={(value: string) => {
                    setOpen(false);
                    onSelect(value);
                }}
            />
        </>
    );
}
