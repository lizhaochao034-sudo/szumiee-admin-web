import { PlusOutlined, RightOutlined, OrderedListOutlined } from '@ant-design/icons';
import { Button, Empty, Input } from 'antd';
import { useId, useRef, useState } from 'react';
import { AdminModal } from '../../shared/AdminModal';
import { useAdminConfirm } from '../../shared/useAdminConfirm';
import { useLocalDraft } from '../../shared/AdminDraftScope';
import { chapterHeading } from './courseEditorModel';
import { sharedCourseLimits } from '../learning-data/sharedCourseRepository';
import { blankChapter, type DraftChapter } from './courseDraftRows';
import ManageChapters from './ManageChapters';

export type { DraftChapter } from './courseDraftRows';
function AddChapter({ apply, close }: { apply: (ch: DraftChapter) => void; close: () => void }) {
    const errorId = useId();
    const [chapter, set] = useState(blankChapter);
    const input = useRef<import('antd').InputRef>(null);
    const dirty = !!(chapter.name || chapter.description);
    const [failed, setFailed] = useState(false);
    const ask = useAdminConfirm();
    useLocalDraft(dirty);
    const invalid = failed && !chapter.name.trim();
    return (
        <AdminModal
            open
            destroyOnHidden
            title="新增章节"
            width={520}
            cancelText="取消"
            okText="确定"
            onCancel={async () => {
                if (!dirty || (await ask('放弃本次修改？'))) close();
            }}
            onOk={() => {
                if (!chapter.name.trim()) {
                    setFailed(true);
                    input.current?.focus();
                    return;
                }
                apply({ ...chapter, name: chapter.name.trim() });
            }}
        >
            <div className="ce-fields ce-new-chapter">
                <label>
                    <span className="admin-required">章节名称</span>
                    <Input
                        required
                        ref={input}
                        aria-label="章节名称"
                        maxLength={120}
                        aria-invalid={invalid}
                        aria-describedby={invalid ? errorId : undefined}
                        value={chapter.name}
                        onChange={(e) => set({ ...chapter, name: e.target.value })}
                    />
                    {invalid && (
                        <span id={errorId} role="alert">
                            请填写章节名称
                        </span>
                    )}
                </label>
                <label>
                    章节说明
                    <Input.TextArea
                        aria-label="章节说明"
                        rows={4}
                        maxLength={2000}
                        value={chapter.description ?? ''}
                        onChange={(e) => set({ ...chapter, description: e.target.value })}
                    />
                </label>
            </div>
        </AdminModal>
    );
}
type Props = {
    chapters: DraftChapter[];
    change?: (chapters: DraftChapter[]) => void;
    disabled: boolean;
    open: (key: string, target?: HTMLElement) => void;
    addShortcut?: boolean;
};

// 管理章节列表与新增入口，进入章节时保留父页位置。
export default function CourseDraftChapters({ chapters, change, disabled, open, addShortcut }: Props) {
    const [modal, setModal] = useState<'manage' | 'new'>();
    const close = () => setModal(undefined);
    const add = change && (
        <Button
            icon={<PlusOutlined aria-hidden />}
            disabled={disabled || chapters.length >= sharedCourseLimits.chapters}
            onClick={() => setModal('new')}
        >
            新增章节
        </Button>
    );
    return (
        <>
            {addShortcut ? (
                <section className="ce-empty">
                    <strong>暂无课程章节</strong>
                    {change && <span>添加章节后即可录入任务</span>}
                    {add}
                </section>
            ) : (
                <section>
                    <div className="ce-row ce-chapter-head">
                        <h3>课程章节</h3>
                        {change && (
                            <div className="ce-tools">
                                {add}
                                <Button
                                    icon={<OrderedListOutlined aria-hidden />}
                                    disabled={disabled}
                                    onClick={() => setModal('manage')}
                                >
                                    管理章节
                                </Button>
                            </div>
                        )}
                    </div>
                    <div className="ce-chapters">
                        {chapters.map((ch, i) => (
                            <button
                                key={ch.key}
                                type="button"
                                data-open-chapter={ch.key}
                                disabled={disabled}
                                onClick={(e) => open(ch.key, e.currentTarget)}
                            >
                                <span>{i + 1}</span>
                                <strong>{chapterHeading(ch.name)}</strong>
                                <small>{ch.tasks.length} 项任务</small>
                                <RightOutlined aria-hidden />
                            </button>
                        ))}
                        {!chapters.length && <Empty description="暂无章节" />}
                    </div>
                </section>
            )}
            {modal === 'new' && change && (
                <AddChapter
                    close={close}
                    apply={(ch) => {
                        close();
                        change([...chapters, ch]);
                        open(ch.key);
                    }}
                />
            )}
            {modal === 'manage' && change && (
                <ManageChapters
                    initial={chapters}
                    close={close}
                    apply={(rows) => {
                        change(rows);
                        close();
                    }}
                />
            )}
        </>
    );
}
