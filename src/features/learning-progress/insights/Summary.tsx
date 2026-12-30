// 预览始终占用两行位置。全局人数与路线、院校及名单查询分离。
import { ArrowRightOutlined } from '@ant-design/icons';
import { Alert, Button, Spin } from 'antd';
import { releaseKey } from '../courseAudit';
import type { ReleasedCourse } from '../useReleasedStats';
import type { Insights } from './useInsights';
import { ProgressLine, ScopeFields } from './Elements';
import { numberText, percentText } from './format';

export function MemberOverview({ model }: { model: Insights }) {
    const counts = model.summary;
    const value = (count: number) => (model.loaded ? count : '—');
    return (
        <section className="li-card li-members" aria-label="成员概况">
            <h2>成员概况</h2>
            <div className="li-member-total">
                一共在学
                <strong>
                    {value(counts.total)} <small>人</small>
                </strong>
            </div>
            <div title={counts.verified ? undefined : '沿用既有统计估算，深圳大学且无参营部门的在训成员。'}>
                深大协会在学
                <b>
                    {value(counts.association)} <small>人</small>
                </b>
            </div>
            <div title={counts.verified ? undefined : '沿用既有统计估算，已有参营部门的在训成员。'}>
                卓工训练营在学
                <b>
                    {value(counts.camp)} <small>人</small>
                </b>
            </div>
            <footer>
                <span className="li-first">
                    初阶 <b>{value(counts.first)}</b> 人
                </span>
                <span className="li-second">
                    中阶 <b>{value(counts.second)}</b> 人
                </span>
            </footer>
        </section>
    );
}

export function StatsNotice({ model }: { model: Insights }) {
    if (model.load && 'denied' in model.load) return null;
    if (model.stats?.error)
        return (
            <Alert
                type="warning"
                title={model.stats.error}
                action={<Button onClick={model.retryStats}>重试发布课程统计</Button>}
            />
        );
    if (!model.stats) return <Spin aria-label="加载发布课程统计" />;
    if (!model.courses.length) return <p>当前范围暂无已发布课程</p>;
    return null;
}

function PreviewCourse({ course, showRoute }: { course: ReleasedCourse; showRoute: boolean }) {
    const ratio = course.expected ? course.completion_percent : null;
    return (
        <article
            className="li-course"
            aria-label={course.name}
            title={showRoute ? course.route_name + ' · ' + course.name : course.name}
        >
            <div className="li-course-title">
                <h3>
                    {course.name}
                    {showRoute && <small>（{course.route_name}）</small>}
                </h3>
                <strong>{percentText(ratio)}</strong>
            </div>
            <div className="li-course-counts">
                <span>
                    应学 <b>{course.expected}</b> 人
                </span>
                <span>
                    学习中 <b>{numberText(course.learning)}</b> 人
                </span>
                <span title="沿用发布快照的已学完人数">
                    已结课 <b>{numberText(course.completed)}</b> 人
                </span>
            </div>
            <ProgressLine value={ratio} label={course.name + '完成率'} />
        </article>
    );
}

// 超过四门的阶段保留独立查看入口，群体页展示全部发布课程。
export function Summary({ model, open }: { model: Insights; open: () => void }) {
    const stage = model.courses.filter((item) => item.stage === model.previewStage);
    return (
        <div className="li-summary">
            <MemberOverview model={model} />
            <section className="li-card li-preview" aria-label="正式课程汇总">
                <div className="li-card-head">
                    <h2>
                        课程完成情况 <small>{model.stats?.data ? model.courses.length : '—'} 门课程</small>
                    </h2>
                    <Button
                        data-focus="group"
                        className="li-pair admin-control"
                        icon={<ArrowRightOutlined aria-hidden />}
                        iconPlacement="end"
                        onClick={open}
                        aria-label="查看群体学习进度"
                    >
                        查看群体学习进度
                    </Button>
                </div>
                <ScopeFields model={model} preview />
                {model.courses.length && stage.length ? (
                    <div className="li-course-grid">
                        {stage.slice(0, 4).map((course) => (
                            <PreviewCourse key={releaseKey(course)} course={course} showRoute={!model.routeId} />
                        ))}
                    </div>
                ) : (
                    <div className="li-course-empty">
                        {model.courses.length ? (
                            <p>已有发布课程，暂无{model.previewStage}课程。可切换课程阶段。</p>
                        ) : (
                            <StatsNotice model={model} />
                        )}
                    </div>
                )}
            </section>
        </div>
    );
}
