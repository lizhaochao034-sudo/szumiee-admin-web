// 行内、批量及编辑中的删除共用确认。引用受保护的目录始终整体跳过。
import { useEffect, useId, useState } from 'react';
import { AdminModal } from '../../../shared/AdminModal';
import { usePageLeave } from '../../../shared/usePageLeave';
import { Inventory } from './MoveDialog';
import { keyOf, errorText, nameOf, type DiskRow } from './data';
import { knownProtection, reconcile, type Outcome, type Protection, type RecycleService } from './recycle';

export type PendingDeletion = { items: DiskRow[]; dirty: boolean; batch: boolean };

// 仅在有正式可恢复删除能力时允许提交。
export function DeleteDialog({
    pending,
    service,
    close,
    done,
}: {
    pending: PendingDeletion;
    service?: RecycleService;
    close: () => void;
    done: (rows: Outcome[]) => void;
}) {
    const { items, dirty, batch } = pending;
    const actionId = useId();
    const [opened, setOpened] = useState(false);
    const [checks, set] = useState<Protection[]>();
    const [issue, show] = useState('');
    const [busy, lock] = useState(false);
    usePageLeave(false, busy);
    useEffect(() => {
        const ctrl = new AbortController();
        const run = service
            ? service.inspect(items, ctrl.signal)
            : Promise.all(
                  items.map(async (item) => ({
                      key: keyOf(item),
                      reason: await knownProtection(item, ctrl.signal),
                  })),
              );
        void run
            .then((rows) => {
                if (!ctrl.signal.aborted) set(rows);
            })
            .catch((e) => {
                if (!ctrl.signal.aborted) show(errorText(e));
            });
        return () => ctrl.abort();
    }, [items, service]);
    const reason = (row: DiskRow) => {
        const result = checks?.find((x) => x.key === keyOf(row));
        return result ? result.reason : '未确认引用状态';
    };
    const allowed = items.filter((x) => !reason(x)),
        blocked = items.filter((x) => reason(x));
    // 只读详情能识别文件的已知引用，目录或不可读引用不能据此推算可删除数量。
    const canSummarize = !!checks && (!!service || blocked.every((x) => reason(x)?.startsWith('正在使用')));
    const protectedAll = canSummarize && !allowed.length;
    const partial = canSummarize && !!blocked.length && !!allowed.length;

    useEffect(() => {
        if (opened && protectedAll) document.getElementById(actionId)?.focus({ preventScroll: true });
    }, [actionId, opened, protectedAll]);

    const title = batch ? '删除资料' : 'name' in items[0] ? '删除文件夹' : '删除文件';
    const confirm = partial
        ? '删除其余 ' + allowed.length + ' 项'
        : batch && canSummarize
          ? '删除 ' + items.length + ' 项'
          : '删除';
    async function submit() {
        if (protectedAll) {
            close();
            return;
        }
        if (!service || !allowed.length || !checks || busy) return;
        lock(true);
        try {
            const completed = reconcile(allowed.map(keyOf), await service.remove(allowed));
            done([
                ...completed,
                ...blocked.map((item) => ({ id: keyOf(item), state: 'skipped' as const, reason: reason(item) })),
            ]);
        } catch (e) {
            show(errorText(e) + ' 请刷新或重新检查。');
            lock(false);
        }
    }
    return (
        <AdminModal
            mask={{ closable: false }}
            open
            className="zl-dialog zl-delete-dialog"
            afterOpenChange={setOpened}
            okType="default"
            width={batch ? 620 : 480}
            title={title}
            onOk={submit}
            onCancel={() => {
                if (!busy) close();
            }}
            okText={protectedAll ? '知道了' : confirm}
            cancelText="取消"
            confirmLoading={busy}
            cancelButtonProps={{ disabled: busy, style: protectedAll ? { display: 'none' } : undefined }}
            okButtonProps={{
                id: actionId,
                danger: !protectedAll,
                disabled: !protectedAll && (!checks || !service || !allowed.length),
            }}
        >
            <div className="zl-fields">
                <Inventory items={items} batch={batch} />
                {checks && blocked.length > 0 && (
                    <div className="zl-protection">
                        {protectedAll && <strong>暂无可删除的项目</strong>}
                        {partial && (
                            <strong>
                                可删除 {allowed.length} 项，跳过 {blocked.length} 项
                            </strong>
                        )}
                        {blocked.some((item) => reason(item)?.startsWith('正在使用')) && (
                            <small>请先在对应模块解除引用。含有被引用文件的文件夹会整体保留。</small>
                        )}
                        {blocked.map((item) => (
                            <div key={keyOf(item)}>
                                <strong>{nameOf(item)}</strong>
                                <span>{reason(item)}</span>
                            </div>
                        ))}
                    </div>
                )}
                {!protectedAll && (
                    <div className="zl-delete-note">
                        删除后将移入回收站，30 天内可还原。{dirty ? '未保存的修改将丢失。' : ''}
                    </div>
                )}
                {!service && !protectedAll && (
                    <div role="alert">
                        {partial && '以上数量仅按当前引用信息预估。'}回收站删除接口待接入，当前无法删除。
                    </div>
                )}
                {issue && <div role="alert">{issue}</div>}
            </div>
        </AdminModal>
    );
}
