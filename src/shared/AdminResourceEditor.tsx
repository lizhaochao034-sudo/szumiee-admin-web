// 文件、链接和资料库共用暂存与关闭策略，文件写入由业务组件处理。
import { Tabs } from 'antd';
import type { ReactNode } from 'react';
import { AdminModal } from './AdminModal';
import { useAdminConfirm } from './useAdminConfirm';
import { useLocalDraft } from './AdminDraftScope';

// 切换页签保留未提交的输入，关闭时仅丢弃本层修改。
export function AdminResourceEditor({
    busy,
    dirty,
    close,
    apply,
    upload,
    links,
    picker,
    children,
    canApply = dirty,
    footerNote,
    activeTab,
    changeTab,
    editing = false,
    okText = '添加资料',
}: {
    busy: boolean;
    dirty: boolean;
    close: () => void;
    apply: () => void;
    upload: ReactNode;
    links: ReactNode;
    picker?: ReactNode;
    children?: ReactNode;
    canApply?: boolean;
    footerNote?: ReactNode;
    activeTab?: string;
    changeTab?: (tab: string) => void;
    editing?: boolean;
    okText?: string;
}) {
    const ask = useAdminConfirm();
    useLocalDraft(dirty, busy);
    return (
        <AdminModal
            open
            destroyOnHidden
            keyboard={!busy}
            closable={!busy}
            mask={{ closable: false }}
            width={picker ? 790 : 592}
            footer={
                footerNote
                    ? (_, { CancelBtn, OkBtn }) => (
                          <div className="admin-resource-footer">
                              <span>{footerNote}</span>
                              <div>
                                  <CancelBtn />
                                  <OkBtn />
                              </div>
                          </div>
                      )
                    : undefined
            }
            title={picker ? '从资料库选取' : editing ? '编辑资料' : '添加资料'}
            okText={okText}
            cancelText="取消"
            okButtonProps={{ disabled: busy || !canApply }}
            cancelButtonProps={{ disabled: busy }}
            onOk={() => {
                if (!busy && canApply) apply();
            }}
            onCancel={async () => {
                if (!busy && (!dirty || (await ask('放弃未应用的资料修改？')))) close();
            }}
        >
            {picker ??
                (editing ? (
                    links
                ) : (
                    <Tabs
                        className="admin-resource-tabs"
                        activeKey={activeTab}
                        onChange={changeTab}
                        items={[
                            { key: 'upload', label: '上传文件', children: upload, disabled: busy },
                            { key: 'links', label: '外部链接', children: links, disabled: busy },
                        ]}
                    />
                ))}
            {children}
        </AdminModal>
    );
}
