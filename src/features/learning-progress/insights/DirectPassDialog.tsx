// 管理员直接通过的独立复核窗口。没有管理员权限适配时，正式页面仅展示禁用的入口。
import { Alert, Button, Input, Radio } from 'antd';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AdminModal } from '../../../shared/AdminModal';
import { AdminSelect } from '../../../shared/AdminSelect';
import { useAdminConfirm } from '../../../shared/useAdminConfirm';
import { useLogoutCheck } from '../../../shared/adminViewSession';
import type { StudentDetail } from '../model';
import type { DirectPass, PassCourse, PassItem, PassRequest } from './learningActions';
import { checkReceipts, passRequest } from './passModel';
import { progressText } from './profileModel';
import { InfoRows } from './ExportDialogs';

type Props = {
    student: StudentDetail;
    action: DirectPass;
    available: PassCourse[];
    onClose: () => void;
    refresh: () => void;
};
function CourseReview({ items, stage, receipts }: { items: PassCourse[]; stage: string; receipts: PassItem[] }) {
    return (
        <section className="li-pass-courses">
            <b>
                {stage}　{items.length} 门课程
            </b>
            {items.map(({ record, status, report }) => {
                const result = receipts.find((r) => r.key === record.key);
                return (
                    <div key={record.key}>
                        <div>
                            <strong>{record.name}</strong>
                            <span>必做进度 {progressText(record.course?.required)}</span>
                        </div>
                        <small>
                            {status}
                            {report && report !== status ? '　' + report : ''}
                        </small>
                        {result && (
                            <p role="status" data-success={result.success}>
                                {result.message}
                            </p>
                        )}
                    </div>
                );
            })}
        </section>
    );
}

// 按固定学员和课程版本复核，超时后只查回执。再次提交只包含已明确失败的版本。
export function DirectPassDialog({ student, action, available, onClose, refresh }: Props) {
    const [mode, setMode] = useState<PassRequest['mode']>('course');
    const [course, setCourse] = useState<string>();
    const [evidence, setEvidence] = useState('');
    const [phase, setPhase] = useState<'select' | 'review' | 'result'>('select');
    const [receipts, setReceipts] = useState<PassItem[]>([]);
    const [busy, setBusy] = useState(false);
    const [pending, setPending] = useState<PassRequest>();
    const [error, setError] = useState('');
    const [opening] = useState(() => ({ student, action, keys: JSON.stringify(available.map((a) => a.record.key)) }));
    const stale =
        opening.student !== student ||
        opening.action !== action ||
        opening.keys !== JSON.stringify(available.map((a) => a.record.key));
    const ask = useAdminConfirm();
    const inFlight = useRef(false);
    const chosen = mode === 'stage' ? available : available.filter((a) => a.record.key === course);
    const remaining = chosen.filter((a) => !receipts.some((item) => item.success && item.key === a.record.key));
    const changed = phase !== 'result' && (!!course || mode === 'stage' || !!evidence.trim());
    const check = useCallback(
        () => (busy ? ('busy' as const) : changed ? ('dirty' as const) : undefined),
        [busy, changed],
    );
    useLogoutCheck(check);
    useEffect(() => {
        if (!changed && !busy) return;
        const warn = (e: BeforeUnloadEvent) => {
            e.preventDefault();
            e.returnValue = true;
        };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [busy, changed]);
    async function cancel() {
        if (inFlight.current) return;
        if (pending && !(await ask('通过结果仍待核对，离开后请先刷新学员记录。', '离开'))) return;
        if (!pending && changed && !(await ask('放弃本次填写的通过信息？'))) return;
        if (pending || receipts.some((r) => r.success)) refresh();
        onClose();
    }
    async function send() {
        if (stale || inFlight.current || phase === 'select' || !remaining.length) return;
        inFlight.current = true;
        setBusy(true);
        setError('');
        try {
            const request = pending ?? passRequest(student, mode, remaining, evidence);
            setPending(request);
            let result: PassItem[] | undefined;
            if (pending) result = await action.reconcile(request);
            else {
                try {
                    result = await action.submit(request);
                } catch {
                    result = await action.reconcile(request);
                }
            }
            if (!result || !checkReceipts(request, result))
                throw new Error('通过结果待核对，请先查询回执，避免重复提交。');
            setPending(undefined);
            setReceipts([...receipts.filter((item) => item.success), ...result]);
            setPhase('result');
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : '回执读取失败，请重新核对');
        } finally {
            inFlight.current = false;
            setBusy(false);
        }
    }
    const title = phase === 'select' ? '管理员直接通过' : phase === 'review' ? '核对通过信息' : '通过回执';
    const review = phase === 'review';
    const selection = phase === 'select';
    const allDone = phase === 'result' && !remaining.length;
    const actionName = pending
        ? '查询回执'
        : selection
          ? '核对通过信息'
          : review
            ? '确认通过'
            : allDone
              ? '完成'
              : '重试失败项';
    const impact =
        mode === 'stage' ? '确认通过' + student.stage + '剩余的 ' + chosen.length + ' 门课程？' : '确认通过所选课程？';
    return (
        <AdminModal
            open
            title={title}
            width={580}
            onCancel={() => void cancel()}
            closable={!busy}
            keyboard={!busy}
            footer={
                <div className="li-pass-footer">
                    <Button disabled>撤销确认</Button>
                    {!allDone && (
                        <Button
                            disabled={busy}
                            autoInsertSpace={false}
                            onClick={() => (review && !pending ? setPhase('select') : void cancel())}
                        >
                            {review && !pending ? '继续修改' : selection ? '取消' : '关闭'}
                        </Button>
                    )}
                    <Button
                        type="primary"
                        autoInsertSpace={false}
                        disabled={stale || !chosen.length}
                        loading={busy}
                        onClick={() => (selection ? setPhase('review') : allDone ? void cancel() : void send())}
                    >
                        {actionName}
                    </Button>
                </div>
            }
        >
            <div className="li-review li-pass">
                <InfoRows
                    rows={[
                        ['学员姓名', student.name],
                        ['学员账号', student.account || '—'],
                        ['对应路线', student.route || '—'],
                        ['学习阶段', student.stage || '—'],
                    ]}
                />
                {selection ? (
                    <>
                        <div className="li-pass-field">
                            <span>通过范围</span>
                            <Radio.Group value={mode} onChange={(event) => setMode(event.target.value)}>
                                <Radio value="course">单门课程</Radio>
                                <Radio value="stage">单个阶段</Radio>
                            </Radio.Group>
                        </div>
                        {mode === 'course' ? (
                            <div className="li-pass-field">
                                <span>课程名称</span>
                                <AdminSelect
                                    aria-label="课程名称"
                                    value={course}
                                    placeholder="请选择当前阶段的课程"
                                    options={available.map(({ record }) => ({ value: record.key, label: record.name }))}
                                    onChange={setCourse}
                                />
                            </div>
                        ) : (
                            <CourseReview items={chosen} stage={student.stage || '—'} receipts={receipts} />
                        )}
                        <label className="li-pass-field">
                            <span>
                                通过依据 <small>选填</small>
                            </span>
                            <Input.TextArea
                                value={evidence}
                                rows={2}
                                aria-label="通过依据"
                                placeholder="可填写认定说明或材料出处"
                                onChange={(event) => setEvidence(event.target.value)}
                            />
                        </label>
                    </>
                ) : (
                    <>
                        {review && (
                            <Alert
                                type="warning"
                                showIcon
                                title={
                                    <>
                                        {impact}
                                        <br />
                                        通过后计入结课，保留实际任务及汇报记录。
                                    </>
                                }
                            />
                        )}
                        <CourseReview items={chosen} stage={student.stage || '—'} receipts={receipts} />
                        <InfoRows rows={[['通过依据', evidence.trim() || '未填写']]} />
                    </>
                )}
                {stale ? (
                    <Alert type="warning" title="学员、版本或权限已变化，请重新核对。" />
                ) : error ? (
                    <Alert type="error" title={error} />
                ) : null}
            </div>
        </AdminModal>
    );
}
