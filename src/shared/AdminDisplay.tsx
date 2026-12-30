// 只展示调用方提供的数据，编码预览没有分配、写入或补零行为。
import { useState, type ReactNode } from 'react';
import { CopyOutlined, DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { App, Button, Empty, Typography, Tooltip } from 'antd';
import './admin-interaction.css';

// 小型卡片及查询结果采用不同提示。
export function AdminEmptyState({ label, filtered = false }: { label: string; filtered?: boolean }) {
    return <Empty description={filtered ? '无匹配' + label : '暂无' + label} />;
}

// 仅统一短标签的外框。颜色和长文案由各自业务场景提供。
export function AdminShortTag({ children, className = '' }: { children: ReactNode; className?: string }) {
    return <span className={'admin-short-tag ' + className}>{children}</span>;
}

// 启停文字和颜色在课程与编码目录保持一致。
export function AdminStatusTag({ enabled }: { enabled: boolean }) {
    return (
        <span className="admin-status-tag" data-enabled={enabled}>
            {enabled ? '已启用' : '已停用'}
        </span>
    );
}

// 引用名称支持悬停、键盘和触屏。展开时仅增加当前行高度。
export function AdminReferenceList({ names }: { names: string[] }) {
    const [expanded, setExpanded] = useState(false);
    if (!names.length) return <span>未引用</span>;
    if (names.length === 1) {
        return (
            <span className="admin-one-reference" title={names[0]}>
                {names[0]}
            </span>
        );
    }
    return (
        <div className="admin-references">
            <Tooltip
                trigger={['hover', 'focus']}
                title={expanded ? null : <div className="admin-ref-tip">{names.join('、')}</div>}
            >
                <button
                    type="button"
                    className="admin-reference"
                    aria-label={names.length + ' 条路线，' + (expanded ? '收起' : '展开')}
                    aria-expanded={expanded}
                    onClick={(e) => {
                        e.stopPropagation();
                        setExpanded(!expanded);
                    }}
                >
                    <span>{names[0]}</span>
                    {!expanded && <span className="admin-reference-count">+{names.length - 1}</span>}
                </button>
            </Tooltip>
            {expanded && names.slice(1).map((name, i) => <div key={i}>{name}</div>)}
        </div>
    );
}

// 仅预览态展示可复制的完整结果，示例态不拼接第二行。
export function AdminRulePreview({
    parts,
    preview = false,
}: {
    parts: { label: string; code: string; note?: string; icon?: ReactNode }[];
    preview?: boolean;
}) {
    const value = parts.map((p) => p.code).join('');
    const complete = parts.length > 0 && parts.every((p) => p.code);
    const { message } = App.useApp();
    async function copy() {
        try {
            await navigator.clipboard.writeText(value);
            void message.success('已复制 ' + value);
        } catch {
            void message.error('复制失败，请选中完整账号手动复制。');
        }
    }
    return (
        <section aria-label="编码规则">
            <div className="admin-rule">
                {parts.map((p) => (
                    <div key={p.label}>
                        <span>
                            {p.icon} {p.label}
                        </span>
                        <strong>{p.code || '—'}</strong>
                        <small>{p.note}</small>
                    </div>
                ))}
            </div>
            {preview && (
                <>
                    完整账号 <Typography.Text aria-live="polite">{complete ? value : '—'}</Typography.Text>
                    <Button
                        type="link"
                        disabled={!complete}
                        aria-label="复制完整账号"
                        icon={<CopyOutlined aria-hidden />}
                        onClick={copy}
                    >
                        复制
                    </Button>
                </>
            )}
        </section>
    );
}

// 批量选择只作用于当前集合，跨筛选的其他选中项保持不变。
export function AdminTableActions({
    add,
    remove,
    count,
    disabled,
    full,
    label,
}: {
    add: () => void;
    remove: () => void;
    count: number;
    disabled: boolean;
    full: boolean;
    label: string;
}) {
    return (
        <div className="admin-row-tools">
            <span className="admin-picked-count">已选 {count} 项</span>
            <Button icon={<PlusOutlined aria-hidden />} disabled={disabled || full} onClick={add}>
                添加{label}
            </Button>
            <Button
                icon={<DeleteOutlined aria-hidden />}
                danger
                data-admin-remove
                disabled={disabled || !count}
                onClick={remove}
            >
                删除{label}
            </Button>
        </div>
    );
}
