// 正式学习情况入口。跨页复用同一范围，切换账号时由管理壳层销毁会话记忆。
import { DownloadOutlined } from '@ant-design/icons';
import { App, Button } from 'antd';
import { useLayoutEffect, useState } from 'react';
import { useViewMemory, useListPosition } from '../../../shared/adminViewSession';
import LearningPageHeader from '../../../shared/LearningPageHeader';
import { GroupProgress } from './GroupProgress';
import { GroupExport } from './ExportDialogs';
import { Roster } from './Roster';
import { Summary } from './Summary';
import { useInsights } from './useInsights';
import './insights.css';

// 从学员或群体页返回时，先还原有效查询，再定位先前的行。
export function LearningInsights({ path }: { path: string }) {
    const model = useInsights(path);
    const { message } = App.useApp();
    const [scope, setScope] = useState<'collective' | 'batch'>();
    const { initial: previousOrigin, remember: rememberOrigin } = useViewMemory<{ id: string; index: number } | null>(
        'learning-origin',
    );
    const active = !model.group && model.ready;
    useListPosition('learning-roster', active);
    useLayoutEffect(() => {
        if (!active || !previousOrigin) return;
        const saved = previousOrigin;
        const frame = requestAnimationFrame(() => {
            const links = Array.from(document.querySelectorAll<HTMLElement>('.li-page [data-focus]'));
            const target = links.find((item) => item.dataset['focus'] === saved.id);
            const fallback = links[Math.min(saved.index, links.length - 1)];
            if (!target) void message.info('原学员已不在当前名单，已定位到可用记录');
            (target ?? fallback)?.focus({ preventScroll: true });
            if (!target) fallback?.scrollIntoView({ block: 'nearest' });
            rememberOrigin(null);
        });
        return () => cancelAnimationFrame(frame);
    }, [active, previousOrigin, rememberOrigin, message]);
    return (
        <section className="li-page">
            {model.group ? (
                <GroupProgress model={model} />
            ) : (
                <>
                    <LearningPageHeader
                        eyebrow="LEARNING INSIGHTS"
                        title="学习情况"
                        className="li-heading"
                        actionsClassName="admin-controls"
                        actions={
                            <Button
                                type="primary"
                                className="li-export"
                                icon={<DownloadOutlined aria-hidden />}
                                onClick={() => setScope('collective')}
                                disabled={!model.ready}
                            >
                                集体导出
                            </Button>
                        }
                    />
                    <Summary
                        model={model}
                        open={() => {
                            rememberOrigin({ id: 'group', index: 0 });
                            model.changeGroup(true);
                        }}
                    />
                    <Roster
                        model={model}
                        leave={(id) =>
                            rememberOrigin({ id, index: model.current.findIndex((row) => row.student.id === id) + 1 })
                        }
                        exportBatch={() => setScope('batch')}
                    />
                </>
            )}
            {scope && <GroupExport model={model} batch={scope === 'batch'} onClose={() => setScope(undefined)} />}
        </section>
    );
}
