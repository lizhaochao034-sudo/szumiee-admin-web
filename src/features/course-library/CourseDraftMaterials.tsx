// 编辑只变更父级草稿，移除仅解除当前关联。课程与章节按各自的真实字段提交。
import { PlusOutlined, FolderOpenOutlined } from '@ant-design/icons';
import { Button } from 'antd';
import { useState } from 'react';
import { useAdminConfirm } from '../../shared/useAdminConfirm';
import { CourseResources } from './CourseResources';
import type { CourseDraft, DraftChapter } from './courseDraftRows';
import MaterialDialog, { type DraftResource } from './MaterialDialog';
import ChapterLibraryPicker from './ChapterLibraryPicker';

type Props = { disabled: boolean } & (
    | { chapter: DraftChapter; change?: (patch: Partial<DraftChapter>) => void }
    | { course: CourseDraft; change?: (patch: Partial<CourseDraft>) => void }
);

// 在章节草稿与资料编辑器之间转换链接及文件引用。
export default function CourseDraftMaterials(props: Props) {
    const [dialog, setDialog] = useState<number | 'library' | 'add'>();
    const ask = useAdminConfirm();
    const chapter = 'chapter' in props;
    const group = chapter ? props.chapter : props.course;
    const notes = chapter ? '' : props.course.material_notes;
    const items: DraftResource[] = [
        ...(chapter
            ? [...(props.chapter.reference_links ?? []), ...(props.chapter.library_materials ?? [])]
            : props.course.materials),
        ...(group.uploads ?? []).map((file) => ({ name: file.name, pending: file })),
    ];
    const remaining = Math.max(0, 50 - items.length);
    function apply(next: DraftResource[], material_notes = notes) {
        const uploads = next.flatMap((row) => (row.pending ? [row.pending] : []));
        const stored = next.filter((row) => !row.pending);
        if ('chapter' in props) {
            props.change?.({
                uploads,
                reference_links: stored.flatMap((row) =>
                    row.url ? [{ name: row.name, url: row.url, description: row.description ?? '' }] : [],
                ),
                library_materials: stored.flatMap((row) =>
                    row.library_file_id && row.library_content_version
                        ? [
                              {
                                  name: row.name,
                                  source: row.source,
                                  library_file_id: row.library_file_id,
                                  library_content_version: row.library_content_version,
                              },
                          ]
                        : [],
                ),
            });
        } else {
            props.change?.({
                uploads,
                material_notes,
                materials: stored.map(({ name, url, oss_key, library_file_id, library_content_version, source }) => ({
                    source,
                    name,
                    url: url ?? null,
                    oss_key: oss_key ?? null,
                    library_file_id,
                    library_content_version,
                })),
            });
        }
        setDialog(undefined);
    }
    async function remove(index: number) {
        if (await ask('移除「' + items[index].name + '」？仅移除当前资料关联。', '移除'))
            apply(items.filter((_, i) => i !== index));
    }
    const close = () => setDialog(undefined);
    return (
        <>
            <CourseResources
                chapter={chapter}
                items={items}
                notes={notes}
                actions={
                    props.change && (
                        <div className="ce-tools ce-resource-tools">
                            <Button
                                icon={<PlusOutlined aria-hidden />}
                                disabled={props.disabled || !remaining}
                                onClick={() => setDialog('add')}
                            >
                                添加资料
                            </Button>
                            <Button
                                icon={<FolderOpenOutlined aria-hidden />}
                                disabled={props.disabled || !remaining}
                                onClick={() => setDialog('library')}
                            >
                                从资料库选取
                            </Button>
                        </div>
                    )
                }
                rowActions={
                    !props.change
                        ? undefined
                        : (i) => (
                              <div className="ce-tools">
                                  <Button
                                      autoInsertSpace={false}
                                      type="link"
                                      disabled={props.disabled}
                                      onClick={() => setDialog(i)}
                                  >
                                      编辑
                                  </Button>
                                  <Button
                                      autoInsertSpace={false}
                                      type="link"
                                      disabled={props.disabled}
                                      danger
                                      onClick={() => void remove(i)}
                                  >
                                      移除
                                  </Button>
                              </div>
                          )
                }
            />
            {props.change && !!group.uploads?.length && (
                <small>文件将在保存课程时上传到资料库，解除关联会保留资料库原件。</small>
            )}
            {dialog === 'library' ? (
                <ChapterLibraryPicker
                    materials={items}
                    remaining={remaining}
                    onConfirm={(rows) =>
                        apply([
                            ...items,
                            ...rows.map((row) =>
                                chapter ? row : { ...row, name: [...row.name].slice(0, 120).join('') },
                            ),
                        ])
                    }
                    onClose={close}
                />
            ) : (
                dialog !== undefined && (
                    <MaterialDialog
                        chapter={chapter}
                        items={items}
                        index={typeof dialog === 'number' ? dialog : undefined}
                        note={notes}
                        close={close}
                        apply={apply}
                    />
                )
            )}
        </>
    );
}
