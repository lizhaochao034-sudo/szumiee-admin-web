// 课程与章节共用的资料弹窗，文件和链接先在当前层校验。
import { UploadOutlined } from '@ant-design/icons';
import { Button, Input } from 'antd';
import { useId, useRef, useState } from 'react';
import { AdminResourceEditor } from '../../shared/AdminResourceEditor';
import { useAdminSession } from '../auth/session';
import { checkPdf } from './courseUploads';
import { readLink } from './courseDraftMaterialsData';
import type { ResourceItem } from './CourseResources';
import type { DraftFile } from './courseDraftRows';

export type DraftResource = ResourceItem & { oss_key?: string | null; pending?: DraftFile };
type Props = {
    items: DraftResource[];
    index?: number;
    note: string;
    chapter: boolean;
    close: () => void;
    apply: (result: DraftResource[], note: string) => void;
};
const reserved = '接口待接入，暂不可保存';
const empty = { name: '', url: '', description: '' };

// 按资料层级区分可提交的字段，关闭时不上传文件。
export default function MaterialDialog({ items, index, note, chapter, close, apply }: Props) {
    const errorId = useId();
    const mayUpload = useAdminSession().identity.write_capabilities?.library_file_write === true;
    const old = index === undefined ? undefined : items[index];
    const [kind, setKind] = useState(old?.url ? 'links' : 'upload');
    const [link, setLink] = useState(
        old?.url ? { name: old.name, url: old.url, description: old.description ?? '' } : empty,
    );
    const [name, setName] = useState(old && !old.url ? old.name : '');
    const [notes, setNotes] = useState(note);
    const [uploads, setUploads] = useState<DraftFile[]>([]);
    const [warning, setWarning] = useState('');
    const [busy, setBusy] = useState(false);
    const lock = useRef(false);
    const fileRef = useRef<HTMLInputElement>(null);
    const limit = Math.max(0, 50 - items.length);
    const external = kind === 'links';
    const raw = link.url.trim();
    const canonical = readLink(raw);
    const max = chapter ? 180 : 120;
    const linkName = link.name.trim() || raw;
    const invalid = !canonical
        ? '请输入以 http:// 或 https:// 开头的有效网址'
        : items.some((item, i) => i !== index && readLink(item.url ?? null) === canonical)
          ? '链接已存在'
          : [...linkName].length > max
            ? '链接较长，请填写 ' + max + ' 字以内的资料名称'
            : '';
    const dirty =
        !!uploads.length ||
        notes !== note ||
        link.name !== (old?.url ? old.name : '') ||
        link.url !== (old?.url ?? '') ||
        link.description !== (old?.description ?? '') ||
        name !== (old && !old.url ? old.name : '');
    const onlyNote = !old && !external && !uploads.length && notes !== note && !name;
    const valid = onlyNote || ((!!old || !!limit) && (external ? !invalid : old ? dirty : !!uploads.length));
    async function accept(list: File[]) {
        if (!mayUpload || lock.current || !list.length) return;
        lock.current = true;
        setBusy(true);
        const errors: string[] = [];
        const next = [...uploads];
        try {
            for (const file of list) {
                if (next.length >= limit) {
                    errors.push('最多添加 50 项资料');
                    break;
                }
                const reason = await checkPdf(file);
                if (reason) {
                    errors.push(reason);
                    continue;
                }
                const duplicate = (item: DraftFile) => item.file.name === file.name && item.file.size === file.size;
                if (next.some(duplicate) || items.some((item) => item.pending && duplicate(item.pending))) {
                    errors.push(file.name + ' 已添加');
                    continue;
                }
                next.push({ key: crypto.randomUUID(), name: !next.length ? name : '', file });
            }
            setUploads(next);
            setWarning(errors.join('，'));
        } finally {
            lock.current = false;
            setBusy(false);
        }
    }
    function submit() {
        if (lock.current || !valid) return;
        if (onlyNote) {
            apply(items, notes);
            return;
        }
        if (external) {
            const replacement = {
                ...old,
                name: linkName,
                url: raw,
                ...(chapter ? { description: link.description.trim() } : {}),
            };
            apply(old ? items.map((it, i) => (i === index ? replacement : it)) : [...items, replacement], notes);
        } else if (old) {
            const next = name.trim() || old.pending?.file.name || old.name;
            apply(
                items.map((it, i) =>
                    i === index
                        ? { ...it, name: next, pending: it.pending ? { ...it.pending, name: next } : undefined }
                        : it,
                ),
                notes,
            );
        } else {
            const additions = uploads.map((upload) => {
                const name = chapter
                    ? upload.file.name
                    : upload.name.trim() || [...upload.file.name].slice(0, 120).join('');
                return { name, pending: { ...upload, name } };
            });
            apply([...items, ...additions], notes);
        }
    }
    function fields(value: string, update: (name: string) => void, isLink: boolean, filename?: string) {
        const nameDisabled = chapter && !isLink;
        const canDescribe = chapter && isLink;
        return (
            <div className="ce-fields ce-material-fields">
                <label>
                    资料名称（选填）
                    <Input
                        disabled={busy || nameDisabled}
                        value={value}
                        aria-label="资料名称（选填）"
                        maxLength={max}
                        placeholder={
                            nameDisabled
                                ? '沿用文件名，改名接口待接入'
                                : isLink
                                  ? '留空时使用链接地址'
                                  : filename || '留空时使用原文件名'
                        }
                        onChange={(e) => update(e.target.value)}
                    />
                    {nameDisabled && <small>章节文件改名接口待接入。</small>}
                </label>
                {isLink && (
                    <label>
                        <span className="admin-required">链接地址</span>
                        <Input
                            aria-label="链接地址"
                            placeholder="https://"
                            aria-required="true"
                            value={link.url}
                            maxLength={2048}
                            aria-invalid={!!raw && !!invalid}
                            aria-describedby={!!raw && !!invalid ? errorId : undefined}
                            onChange={(e) => setLink({ ...link, url: e.target.value })}
                        />
                        {!!raw && invalid && (
                            <span id={errorId} role="alert">
                                {invalid}
                            </span>
                        )}
                    </label>
                )}
                <label>
                    资料说明（选填）
                    <Input.TextArea
                        aria-label="资料说明（选填）"
                        autoSize={{ minRows: 2, maxRows: 5 }}
                        maxLength={1000}
                        disabled={!canDescribe}
                        placeholder={canDescribe ? '请输入资料说明或阅读建议' : reserved}
                        value={canDescribe ? link.description : ''}
                        onChange={(e) => setLink({ ...link, description: e.target.value })}
                    />
                </label>
            </div>
        );
    }
    const files = (
        <>
            <input
                ref={fileRef}
                aria-label="选择资料文件"
                disabled={!mayUpload || busy}
                type="file"
                accept=".pdf,.doc,.docx"
                multiple
                hidden
                onChange={(e) => {
                    void accept(Array.from(e.target.files ?? []));
                    e.target.value = '';
                }}
            />
            <button
                className="ce-drop ce-file-drop"
                type="button"
                disabled={!mayUpload || busy}
                onClick={() => fileRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                    e.preventDefault();
                    void accept(Array.from(e.dataTransfer.files));
                }}
            >
                <UploadOutlined aria-hidden />
                <strong>{mayUpload ? '点击选择或拖放文件' : '当前账号无权上传资料文件'}</strong>
                <small>PDF（最大 10 MB） · Word（.doc、.docx）接口待接入</small>
            </button>
            {warning && (
                <p role="alert" className="ce-file-alert">
                    {warning}
                </p>
            )}
            {uploads.length
                ? uploads.map((file, i) => (
                      <div key={file.key} className="ce-file-entry">
                          <div className="ce-row">
                              <strong>{file.file.name}</strong>
                              <Button
                                  type="link"
                                  danger
                                  disabled={busy}
                                  onClick={() => {
                                      setUploads(uploads.filter((item) => item !== file));
                                      setWarning('');
                                  }}
                              >
                                  移除
                              </Button>
                          </div>
                          {fields(
                              file.name,
                              (n) => setUploads(uploads.map((item, j) => (i === j ? { ...item, name: n } : item))),
                              false,
                              file.file.name,
                          )}
                      </div>
                  ))
                : fields(name, setName, false)}
        </>
    );
    const links = fields(link.name, (name) => setLink({ ...link, name }), true);
    return (
        <AdminResourceEditor
            editing={!!old}
            activeTab={kind}
            changeTab={setKind}
            busy={busy}
            dirty={dirty}
            canApply={valid}
            close={close}
            apply={submit}
            okText={old ? '保存修改' : onlyNote ? '保存说明' : '添加资料'}
            footerNote={!old && !external ? '已选 ' + uploads.length + ' 项 · 可选 ' + limit + ' 项' : undefined}
            upload={files}
            links={old && !external ? fields(name, setName, false, old.name) : links}
        >
            <details className="ce-notes" open={!!note}>
                <summary>整组资料说明（选填）</summary>
                <label>
                    整组说明
                    <Input.TextArea
                        aria-label="整组说明"
                        disabled={chapter}
                        value={notes}
                        placeholder={chapter ? reserved : '适用于本组全部资料'}
                        maxLength={2000}
                        autoSize={{ minRows: 2, maxRows: 5 }}
                        onChange={(e) => setNotes(e.target.value)}
                    />
                </label>
            </details>
        </AdminResourceEditor>
    );
}
