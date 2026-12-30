// 学习情况的数值、状态和范围选择。缺失值保留空态，不绘制虚构进度。
import { ArrowLeftOutlined } from '@ant-design/icons';
import { Button } from 'antd';
import { AdminShortTag } from '../../../shared/AdminDisplay';
import { AdminSelect } from '../../../shared/AdminSelect';
import type { ProgressCount } from '../model';
import type { Insights } from './useInsights';
import { allRoutes } from './rosterModel';
import { percentText } from './format';

// 进度条和分数共用同一分母；零分母不显示 0%。
export function ProgressLine({ value, label }: { value?: number | null; label: string }) {
    return (
        <span
            role="progressbar"
            className="li-track"
            aria-label={label}
            aria-valuenow={value ?? undefined}
            aria-valuetext={value == null ? '暂无进度' : undefined}
        >
            <span style={{ width: (value ?? 0) + '%' }} />
        </span>
    );
}

export function CountProgress({ count, label, title }: { count?: ProgressCount; label: string; title?: string }) {
    const value = count?.count ? Math.round((100 * count.done) / count.count) : null;
    return (
        <span className="li-count-progress" title={title} data-gap="progress">
            <span>
                <small>{count?.count ? count.done + '/' + count.count : '—'}</small>
                <b>{percentText(value)}</b>
            </span>
            <ProgressLine value={value} label={label} />
        </span>
    );
}

const tones: Record<string, string> = {
    初阶: 'first',
    中阶: 'second',
    未开始: 'neutral',
    学习中: 'second',
    待汇报: 'first',
    待确认: 'purple',
    汇报未通过: 'danger',
    已结课: 'success',
    已完成: 'success',
    已通过: 'success',
    已退出: 'neutral',
    退出培训: 'neutral',
    未解锁: 'neutral',
    正在培训: 'second',
    未开放: 'neutral',
    待核对: 'neutral',
    未完成: 'neutral',
    已打卡: 'success',
};

export function LearningTag({ label, identity = false }: { label: string; identity?: boolean }) {
    return (
        <AdminShortTag className={'li-tag li-' + (identity ? 'purple' : (tones[label] ?? 'neutral'))}>
            {label}
        </AdminShortTag>
    );
}

export function BackToProgress({ onBack, group }: { onBack: () => void; group?: boolean }) {
    return (
        <Button className="li-pair" data-admin-back="" icon={<ArrowLeftOutlined aria-hidden />} onClick={onBack}>
            {group ? '返回群体学习进度' : '返回学习情况'}
        </Button>
    );
}

// 上方的范围筛选联动名单和课程，课程阶段仅改变主页面预览。
export function ScopeFields({ model, preview = false }: { model: Insights; preview?: boolean }) {
    const stages = [...new Set(['初阶', '中阶', ...model.courses.map((c) => c.stage)])];
    const schools = new Set(model.schools);
    if (model.school) schools.add(model.school);
    return (
        <div className={'li-scope' + (preview ? ' li-preview-scope' : '')}>
            {preview && (
                <label>
                    课程阶段
                    <AdminSelect
                        className="admin-quick-filter"
                        aria-label="课程阶段"
                        value={model.previewStage}
                        options={stages.map((s) => ({ value: s, label: s }))}
                        onChange={(value: string) => model.update({ previewStage: value }, false)}
                    />
                </label>
            )}
            <label>
                学习路线
                <AdminSelect
                    className="admin-quick-filter"
                    aria-label="学习路线"
                    value={model.routeId || allRoutes}
                    onChange={(route: string) => model.update({ route, previewStage: '' })}
                    options={[
                        ...model.routes.map((r) => ({
                            value: r.id,
                            label: r.name + (r.published === false ? '（未发布）' : ''),
                        })),
                        { value: allRoutes, label: '全部路线' },
                    ]}
                />
            </label>
            <label>
                统计院校
                <AdminSelect
                    className="admin-quick-filter"
                    aria-label="统计院校"
                    value={model.school}
                    onChange={(statsSchool: string) => model.update({ statsSchool })}
                    options={[{ value: '', label: '全部院校' }, ...[...schools].map((s) => ({ value: s, label: s }))]}
                />
            </label>
        </div>
    );
}
