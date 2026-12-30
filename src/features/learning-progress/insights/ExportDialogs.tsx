// V17 三类导出共用信息卡、范围快照和防重复提交。原教师确认与导出能力彼此独立。
import { Alert, App, Button, Checkbox } from 'antd';
import { useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AdminModal } from '../../../shared/AdminModal';
import { useAdminSession } from '../../auth/session';
import type { StudentDetail } from '../model';
import { groupAudience, personalAudience } from './exportScope';
import { LearningActionContext, type ExportAudience } from './learningActions';
import { learningWorkbook, startFileDownload } from './learningWorkbook';
import { personalCsv } from './personalCsv';
import type { Insights } from './useInsights';
import './review.css';

type Props = {
    scope: ExportAudience;
    student?: StudentDetail;
    children: ReactNode;
    description: string;
    onClose: () => void;
};

// 资料项的名称和值保持两列，超长账号和路线可换行。
export function InfoRows({ rows }: { rows: [string, ReactNode][] }) {
    return (
        <dl className="li-review-info">
            {rows.map(([label, value]) => (
                <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                </div>
            ))}
        </dl>
    );
}

function ExportDialog({ scope, student, children, description, onClose }: Props) {
    const { message } = App.useApp();
    const { exportData } = useContext(LearningActionContext);
    const [base] = useState(() => ({ scope, student, exportData }));
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const active = useRef<AbortController | null>(null);
    const stale = base.scope.scopeKey !== scope.scopeKey || base.student !== student || base.exportData !== exportData;
    const complete = scope.members.length > 0 && scope.members.every((m) => scope.courseKeys.get(m.id)?.length);
    const csv = !!student && !exportData;
    const allowed = !!(csv || (exportData && complete));
    const label = scope.mode === 'personal' ? '个人' : scope.mode === 'batch' ? '批量' : '集体';
    const filename = label + '学习记录.xlsx';
    useEffect(() => () => active.current?.abort(), []);
    useLayoutEffect(() => {
        if (stale) active.current?.abort();
    }, [stale]);
    async function submit() {
        if (stale || active.current || !allowed) return;
        const controller = new AbortController();
        active.current = controller;
        setBusy(true);
        setError('');
        try {
            const file =
                student && !exportData
                    ? personalCsv(student)
                    : exportData
                      ? learningWorkbook(scope, await exportData(scope, controller.signal))
                      : undefined;
            if (!file || controller.signal.aborted) return;
            startFileDownload(file, csv ? '学员学习记录.csv' : filename);
            void message.success('已发起下载');
            onClose();
        } catch (reason) {
            if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '生成文件失败，请重试');
        } finally {
            active.current = null;
            setBusy(false);
        }
    }
    return (
        <AdminModal
            open
            title={label + '导出学习记录'}
            width={520}
            onCancel={() => {
                active.current?.abort();
                onClose();
            }}
            footer={
                <>
                    <Button
                        autoInsertSpace={false}
                        onClick={() => {
                            active.current?.abort();
                            onClose();
                        }}
                    >
                        取消
                    </Button>
                    <Button type="primary" disabled={!allowed || stale} loading={busy} onClick={() => void submit()}>
                        {busy ? '生成中' : error ? '重试导出' : '确认导出'}
                    </Button>
                </>
            }
        >
            <div className="li-review">
                {children}
                <p className="li-review-note">{description}</p>
                {stale ? (
                    <Alert type="warning" title="预览范围、学习记录或权限已变化，请重新打开导出。" />
                ) : error ? (
                    <Alert type="error" title={error} />
                ) : null}
                {exportData && !complete && (
                    <Alert type="warning" title="没有完整的可导出课程记录，请核对范围和版本。" />
                )}
            </div>
        </AdminModal>
    );
}

// 个人下载保留旧 CSV。工作簿能力到位前不把其他字段混入原文件。
export function PersonalExport({ student, onClose }: { student: StudentDetail; onClose: () => void }) {
    const { identity } = useAdminSession();
    const { exportData } = useContext(LearningActionContext);
    const scope = personalAudience(student, identity.id);
    return (
        <ExportDialog
            scope={scope}
            student={student}
            onClose={onClose}
            description={
                exportData
                    ? '导出当前及历史课程、章节、任务和结课记录（Excel 工作簿）。'
                    : '当前导出为 CSV，包含该学员已有的课程、章节、任务和历史记录。Excel 工作簿暂未开放。'
            }
        >
            <InfoRows
                rows={[
                    ['学员姓名', student.name],
                    ['学员账号', student.account || '—'],
                    ['对应路线', scope.route],
                ]}
            />
            {!exportData && (
                <details>
                    <summary>查看导出课程（{student.courses.length}）</summary>
                    <ul>
                        {student.courses.map((course, i) => (
                            <li key={i}>
                                {course.name}
                                {course.version == null ? '' : ' · v' + course.version}
                                {course.archived ? '（历史）' : ''}
                            </li>
                        ))}
                    </ul>
                </details>
            )}
        </ExportDialog>
    );
}

function BatchDetails({ scope, page }: { scope: ExportAudience; page: number }) {
    const { exportData } = useContext(LearningActionContext);
    const counts = scope.members.map((s) => scope.courseKeys.get(s.id)?.length);
    const total = counts.every(Boolean) ? counts.reduce<number>((n, x) => n + (x ?? 0), 0) : undefined;
    return (
        <>
            <div className="li-batch-header">
                <span>
                    第 {page} 页已选 <b>{scope.members.length}</b> 人
                </span>
                <span>
                    {exportData ? '共' : '已核对'} {total ?? '—'} 条课程记录
                </span>
            </div>
            <ul className="li-batch-members" aria-label="本页已选成员">
                {scope.members.map((s, i) => (
                    <li key={s.id}>
                        <span>{s.name}</span>
                        <small>{s.account || '暂无账号'}</small>
                        <span>{counts[i] ?? '—'} 门课</span>
                    </li>
                ))}
            </ul>
        </>
    );
}

function LegacyOverview({ model, scope }: { model: Insights; scope: ExportAudience }) {
    const totals = scope.members.filter((s) => s.training === 'active').length;
    return (
        <details>
            <summary>查看课程及认定统计</summary>
            <p>实际在学人数　{totals} 人</p>
            {model.stats?.error ? <Alert type="warning" title={model.stats.error} /> : null}
            {model.courses.length ? (
                <ul>
                    {model.courses.map((c) => (
                        <li key={JSON.stringify([c.route_id, c.course_id, c.version_id])}>
                            <b>{c.name}</b>　应学 {c.expected} 人，已学完 {c.completed ?? '—'} 人
                        </li>
                    ))}
                </ul>
            ) : (
                <p>暂无发布课程</p>
            )}
            <h3>路线名单工程师认定人数</h3>
            <ul aria-label="四级认定人数">
                {['初阶', '中阶', '高阶', '卓越'].map((level) => (
                    <li key={level}>{level}：暂缺</li>
                ))}
            </ul>
        </details>
    );
}

// 集体导出使用所有分页的当前筛选，批量窗口仅绑定本页有效勾选。
export function GroupExport({ model, batch, onClose }: { model: Insights; batch: boolean; onClose: () => void }) {
    const { identity } = useAdminSession();
    const { exportData } = useContext(LearningActionContext);
    const [history, setHistory] = useState(model.include);
    const scope = groupAudience(model, batch, history, identity.id);
    const canInclude =
        model.include && model.visible.some((r) => r.student.training === 'withdrawn' && r.student.routePublished);
    const text = batch
        ? '仅导出以上成员的学习记录，每门课程一行。'
        : '导出所有分页中符合筛选条件且已分配路线的成员，每门课程一行。勾选成员不影响导出范围。';
    const format = batch ? '文件格式为 Excel（.xlsx）。' : '文件格式为 Excel 工作簿。';
    // 旧发布核对接口不能证明学员的所有版本均已返回，不把应学记录数当作完整导出总数。
    const preview = batch ? '仅统计已选成员在当前发布版本的应学和历史名单，可能缺少未开放课程和其他版本。' : text;
    const description = exportData ? text + format : preview + '当前仅支持预览，Excel 下载暂未开放。';
    return (
        <ExportDialog key={String(history)} scope={scope} onClose={onClose} description={description}>
            {batch ? (
                <BatchDetails scope={scope} page={model.page} />
            ) : (
                <>
                    <InfoRows
                        rows={[
                            ['学习路线', scope.route],
                            ['统计院校', scope.school],
                            ['导出范围', scope.range],
                            ['导出人数', scope.members.length + ' 人'],
                        ]}
                    />
                    {canInclude && (
                        <Checkbox checked={history} onChange={(event) => setHistory(event.target.checked)}>
                            纳入已退出培训的历史学员
                        </Checkbox>
                    )}
                    {!exportData && <LegacyOverview model={model} scope={scope} />}
                </>
            )}
        </ExportDialog>
    );
}
