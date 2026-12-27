// 课程和章节共用的资料展示框，以文件标识和实际内容修订读取原件。
import { useState, type ReactNode } from 'react';
import { downloadLibraryFile } from '../engagement/libraryFiles';
import type { SelectedSource } from './courseDraftMaterialsData';
import { readLink } from './courseDraftMaterialsData';
import './course-resources.css';

export type ResourceItem = SelectedSource & {
    name: string;
    url?: string | null;
    library_file_id?: string | null;
    library_content_version?: number | null;
    description?: string | null;
};

// 选取文件时可校验原文件名与长度。历史引用可能只提供自定义显示名，不能将其当作原名。
function ResourceLink({ item, path }: { item: ResourceItem; path: string }) {
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const { source, library_file_id: file_id, library_content_version: content_version } = item;

    if (!source || !file_id || !content_version) {
        return (
            <a href={path} target="_blank" rel="noopener noreferrer">
                {item.name}
            </a>
        );
    }

    return (
        <>
            <a
                href={path}
                aria-disabled={busy}
                onClick={(event) => {
                    event.preventDefault();
                    if (busy) return;
                    setBusy(true);
                    setError('');
                    void downloadLibraryFile({ file_id, content_version, ...source })
                        .catch((cause: unknown) =>
                            setError(cause instanceof Error ? cause.message : '下载中断，请重试。'),
                        )
                        .finally(() => setBusy(false));
                }}
            >
                {item.name}
            </a>
            {error && (
                <div role="alert" className="ce-file-alert">
                    {error}
                </div>
            )}
        </>
    );
}

// 仅开放站内资料下载及有效 HTTP(S) 外链，旧 OSS 键不显示为链接。
export function CourseResources({
    chapter = false,
    items,
    notes,
    actions,
    rowActions,
}: {
    chapter?: boolean;
    items: ResourceItem[];
    notes?: string | null;
    actions?: ReactNode;
    rowActions?: (index: number) => ReactNode;
}) {
    return (
        <section className="course-resources">
            <div className="resource-heading">
                <strong>{chapter ? '本章参考资料' : '课程资源与资料'}</strong>
                <span>共 {items.length} 项</span>
                {actions}
            </div>
            {notes && (
                <p className="resource-notes">
                    {chapter ? '参考资料说明' : '学习资料说明'}　{notes}
                </p>
            )}
            {items.length ? (
                <ul>
                    {items.map((item, index) => {
                        const path =
                            item.library_file_id && item.library_content_version
                                ? '/api/auth/library/files/' +
                                  encodeURIComponent(item.library_file_id) +
                                  '/content?content_version=' +
                                  item.library_content_version
                                : readLink(item.url ?? null);
                        return (
                            <li key={(item.library_file_id ?? item.url ?? item.name) + '-' + index}>
                                <div>
                                    {path ? <ResourceLink path={path} item={item} /> : <span>{item.name}</span>}
                                    {item.description && <p>{item.description}</p>}
                                </div>
                                {rowActions?.(index)}
                            </li>
                        );
                    })}
                </ul>
            ) : (
                <span>{chapter ? '暂无参考资料' : '暂无课程资料'}</span>
            )}
        </section>
    );
}
