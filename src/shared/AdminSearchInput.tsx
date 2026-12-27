// 统一搜索图标和清空入口。输入法组字完成后再通知查询页。
import { SearchOutlined } from '@ant-design/icons';
import { Input, type InputProps, type InputRef } from 'antd';
import { useRef, useState } from 'react';

type SearchProps = Pick<InputProps, 'type' | 'aria-label' | 'placeholder' | 'disabled' | 'maxLength' | 'style'> & {
    value: string;
    onClear?: () => void;
    searchLabel?: string;
    onSearch?: (text: string) => void;
    onQuery: (text: string) => void;
};

// 组字期间由输入框临时保存文本，页面拥有最终查询条件。
export function AdminSearchInput({ value, onQuery, onSearch, onClear, searchLabel, ...props }: SearchProps) {
    const field = useRef<InputRef>(null);
    const [composition, setComposition] = useState<string>();
    return (
        <Input
            ref={field}
            allowClear
            onClear={() => {
                setComposition(undefined);
                onClear?.();
                field.current?.focus({ preventScroll: true });
            }}
            type="search"
            className="admin-search"
            prefix={
                onSearch && searchLabel ? (
                    <button
                        type="button"
                        className="roster-search-trigger"
                        aria-label={searchLabel}
                        disabled={props.disabled}
                        onClick={() => {
                            if (composition === undefined) onSearch(value);
                        }}
                    >
                        <SearchOutlined aria-hidden />
                    </button>
                ) : (
                    <SearchOutlined aria-hidden />
                )
            }
            {...props}
            value={composition ?? value}
            onPressEnter={(event) => {
                if (!event.nativeEvent.isComposing && composition === undefined) onSearch?.(event.currentTarget.value);
            }}
            onCompositionStart={(event) => setComposition(event.currentTarget.value)}
            onCompositionEnd={(event) => {
                setComposition(undefined);
                onQuery(event.currentTarget.value);
            }}
            onChange={(event) => {
                if (composition !== undefined) setComposition(event.target.value);
                else onQuery(event.target.value);
            }}
        />
    );
}
