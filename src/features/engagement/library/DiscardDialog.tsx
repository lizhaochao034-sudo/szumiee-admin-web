// 资料管理内共用放弃确认，取消时保留父层表单及本地文件。
import { AdminModal } from '../../../shared/AdminModal';

export function DiscardDialog({
    cancel,
    discard,
    editing = false,
}: {
    cancel: () => void;
    discard: () => void;
    editing?: boolean;
}) {
    return (
        <AdminModal
            mask={{ closable: false }}
            className="zl-dialog zl-discard-dialog"
            open
            width={420}
            title="放弃修改？"
            okType="default"
            cancelText="取消"
            okText="放弃修改"
            okButtonProps={{ danger: true }}
            onCancel={cancel}
            onOk={discard}
        >
            {editing ? '将放弃未保存的信息和文件选择。已确认的内容替换会保留。' : '本次填写的内容将不会保留。'}
        </AdminModal>
    );
}
