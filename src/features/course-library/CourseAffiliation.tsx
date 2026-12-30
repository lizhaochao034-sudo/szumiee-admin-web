// 由路线草稿和发布快照合并引用，不把某一次引用推断为唯一所有者。
import { AdminReferenceList } from '../../shared/AdminDisplay';
import type { RouteRecord } from '../learning-data/types';
import { routeLabel } from './courseEditorModel';

// 单选或复选标签里不嵌套展开按钮，直接列出全部路线，便于区分同名课程。
export function CourseSourceLine({ routes, failed }: { routes?: RouteRecord[]; failed?: boolean }) {
    if (!routes) return <small className="cl-source">{failed ? '路线引用读取失败' : '读取路线中…'}</small>;
    if (!routes.length) return <small className="cl-source">未关联路线</small>;
    return (
        <small className="cl-source">
            {routes.map(routeLabel).join('、')}
            {routes.length > 1 && <span>（多路线引用，归属待核）</span>}
        </small>
    );
}

// 只有完整读取路线后才可标记为未关联。历史多引用保留所有来源。
export function CourseAffiliation({ routes, failed }: { routes?: RouteRecord[]; failed?: boolean }) {
    if (!routes) return <span>{failed ? '读取失败' : '读取中…'}</span>;
    if (!routes.length) return <span>未关联路线</span>;
    return (
        <div className="cl-affiliation" title="按当前编排与最近发布快照显示路线引用">
            <AdminReferenceList names={routes.map(routeLabel)} />
            {routes.length > 1 && <small>多路线引用，归属待核</small>}
        </div>
    );
}
