// 管理后台普通与可搜索下拉框，统一菜单和触发框的间距。
import { Select, type SelectProps } from 'antd';
import type { ComponentRef, KeyboardEvent, RefAttributes } from 'react';

type SelectOption = NonNullable<SelectProps<unknown>['options']>[number];
const below: SelectProps['popupAlign'] = { offset: [0, 6] };
const above: SelectProps['popupAlign'] = { offset: [0, -6] };

// 仅在普通单选展开时操作当前列表。沿用组件处理悬停、选中和 aria-activedescendant 的逻辑。
function moveToBoundary(input: HTMLElement, last: boolean) {
    const list = document.getElementById(input.getAttribute('aria-controls') ?? '');
    const items = list?.querySelectorAll<HTMLElement>('[role="option"]:not([aria-disabled="true"])');
    const target = items?.[last ? items.length - 1 : 0];
    if (!target) return;
    target.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

// 组词期间不把确认键交给菜单。Tab 只离开控件，避免选中临时高亮项。
function onSelectKey(event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>, searchable: boolean) {
    const input = event.currentTarget;
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) {
        event.stopPropagation();
        return;
    }
    if (input.getAttribute('aria-expanded') !== 'true') return;
    if (event.key === 'Tab') {
        event.stopPropagation();
        return;
    }
    if (searchable || event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault();
        moveToBoundary(input, event.key === 'End');
    } else if (event.key === ' ') {
        event.preventDefault();
        event.stopPropagation();
        const active = document.getElementById(input.getAttribute('aria-activedescendant') ?? '');
        if (active?.matches('[role="option"]:not([aria-disabled="true"])')) {
            // 等当前按键的展开逻辑结束后再交给选项确认，避免菜单被立即重新打开。
            queueMicrotask(() => active.isConnected && active.click());
        }
    }
}

// 普通单选保留完整选项供首尾定位，可搜索列表继续使用原有的虚拟滚动与键入行为。
export function AdminSelect<Value = unknown, Option extends SelectOption = SelectOption>(
    props: SelectProps<Value, Option> & RefAttributes<ComponentRef<typeof Select>>,
) {
    const searchable = !!props.showSearch;
    return (
        <Select<Value, Option>
            popupAlign={props.placement?.startsWith('top') ? above : below}
            virtual={searchable || !!props.mode}
            notFoundContent="无匹配结果"
            {...props}
            onInputKeyDown={(event) => {
                props.onInputKeyDown?.(event);
                if (!props.mode && !event.isPropagationStopped()) onSelectKey(event, searchable);
            }}
        />
    );
}
