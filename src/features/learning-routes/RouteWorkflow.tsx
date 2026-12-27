// 按预期更新时间归档整条路线，仅在服务端确认归档后更新目录。
import { useRef, useState } from 'react';
import { Alert, Input } from 'antd';
import { useLocalDraft } from '../../shared/AdminDraftScope';
import { AdminModal } from '../../shared/AdminModal';
import { useAdminConfirm } from '../../shared/useAdminConfirm';
import { requestData } from '../organizations/data';

import type { RouteContent } from '../learning-data/types';
import { RouteSummary } from './RouteSummary';

type ArchiveProps = {
    id: string;
    route: RouteContent;
    count?: number;
    stamp?: string;
    close: () => void;
    onArchived: (id: string) => void;
};

// 删除沿用后台的归档语义。发布快照和名单均保留。
export default function RouteWorkflow({ id, route, count, stamp, close, onArchived }: ArchiveProps) {
    const [reason, setReason] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [archived, setArchived] = useState(false);
    const lock = useRef(false);
    const ask = useAdminConfirm();
    useLocalDraft(!archived && !!reason.trim(), busy && !archived);
    async function submit() {
        if (archived || !reason.trim() || !stamp || lock.current) return;
        lock.current = true;
        setBusy(true);
        setError('');
        try {
            const row = await requestData<{ route_id: string; archived_at: string; status: string }>(
                'learning/routes/' + encodeURIComponent(id) + '/archive',
                { method: 'POST', body: JSON.stringify({ expected_updated_at: stamp, reason: reason.trim() }) },
            );
            if (!row.archived_at || row.route_id !== id || row.status !== 'archived')
                throw Error('未能确认归档结果，请重新读取路线目录核对。');
            setArchived(true);
        } catch (e) {
            setError(e instanceof Error ? e.message : '操作未完成，请核对服务端状态。');
        } finally {
            lock.current = false;
            setBusy(false);
        }
    }
    return (
        <AdminModal
            destroyOnHidden
            open={!archived}
            afterClose={() => {
                if (archived) requestAnimationFrame(() => onArchived(id));
            }}
            title="删除整条学习路线"
            width={520}
            okText="确认删除路线"
            cancelText="取消"
            okType="default"
            okButtonProps={{ danger: true, disabled: !stamp || !reason.trim() }}
            confirmLoading={busy}
            mask={{ closable: false }}
            keyboard={!busy}
            closable={!busy}
            cancelButtonProps={{ disabled: busy }}
            onOk={submit}
            onCancel={async () => {
                if (!lock.current && (!reason.trim() || (await ask('放弃填写的归档原因？')))) close();
            }}
        >
            <strong>{route.name}</strong>
            <RouteSummary route={route} count={count} />
            <p>删除采用归档方式，路线将从正常路线列表中移除。</p>
            <ul>
                <li>保留已发布快照及历史名单。</li>
                <li>不删除课程库中的独立课程及资料。</li>
            </ul>
            <label className="lr-archive-reason">
                <span className="admin-required">归档原因</span>
                <Input.TextArea
                    value={reason}
                    aria-label="归档原因"
                    maxLength={1000}
                    rows={2}
                    aria-required="true"
                    disabled={busy}
                    onChange={(event) => setReason(event.target.value)}
                />
            </label>
            {error && <Alert type="error" title={error} />}
        </AdminModal>
    );
}
