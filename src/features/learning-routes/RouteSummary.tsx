// 用同一份路线数据展示发布与归档前的核对项。
import type { RouteContent } from '../learning-data/types';

// 名单尚未读完时保留占位，避免误报零名成员。
export function RouteSummary({ route, count }: { route: RouteContent; count?: number }) {
    const courses = route.stages.reduce((total, stage) => total + stage.courses.length, 0);
    return (
        <dl aria-label="路线概况" className="lr-confirm-summary">
            <div>
                <dt>适用期次</dt>
                <dd>{route.period}</dd>
            </div>
            <div>
                <dt>阶段</dt>
                <dd>{route.stages.length}</dd>
            </div>
            <div>
                <dt>课程</dt>
                <dd>{courses}</dd>
            </div>
            <div>
                <dt>适用成员</dt>
                <dd>{count ?? '—'}</dd>
            </div>
        </dl>
    );
}
