// 校验待上传资料并复用已确认的上传回执。
import { uploadLibraryFile, MAX_UPLOAD_BYTES, validLibraryFilename } from '../engagement/libraryFiles';
import type { ChapterLibraryMaterial } from '../learning-data/types';
import type { CourseDraft, DraftFile } from './courseDraftRows';

// 检查文件名、大小及 PDF 文件头，Word 保留待接入提示。
export async function checkPdf(file: File) {
    if (/\.docx?$/i.test(file.name)) return 'Word 上传接口待接入，本次未添加该文件。';
    if (!/\.pdf$/i.test(file.name) || !file.size) return file.name + ' 格式不支持或内容为空';
    if (!validLibraryFilename(file.name)) return '文件名无效，请重新选择。';
    if (file.size > MAX_UPLOAD_BYTES) return file.name + ' 超过 10 MB';
    try {
        if ((await file.slice(0, 5).text()) !== '%PDF-') return file.name + ' 不是有效的 PDF 文件。';
    } catch {
        return file.name + ' 当前文件已失效，请重新选择。';
    }
    return '';
}
// 只在保存课程时写资料库。保存关联失败可以复用已上传文件，结果不明时不得自动重复上传。
export function courseUploads() {
    const previous = new WeakMap<File, ChapterLibraryMaterial | null>();
    let stored = false;
    async function upload(item: DraftFile) {
        const error = await checkPdf(item.file);
        if (error) throw Error(error);
        const prior = previous.get(item.file);
        if (prior) return prior;
        const uncertain = item.file.name + ' 的上传结果未确认，请先核对资料库，再从资料库选取或重新选择文件。';
        if (prior === null) throw Error(uncertain);
        const result = await uploadLibraryFile(item.file, {
            purpose: 'general',
            folder_id: null,
            title: [...item.name].slice(0, 120).join(''),
            description: '',
        });
        if (result.state !== 'confirmed') {
            previous.set(item.file, null);
            throw Error(uncertain);
        }
        stored = true;
        const ref = {
            library_file_id: result.file.file_id,
            library_content_version: result.file.content_version,
            name: result.file.filename,
        };
        previous.set(item.file, ref);
        return ref;
    }
    async function resolve(value: CourseDraft) {
        const materials = [...value.materials];
        for (const file of value.uploads) {
            const ref = await upload(file);
            materials.push({ ...ref, name: file.name, oss_key: null, url: null });
        }
        const chapters = [];
        for (const ch of value.chapters) {
            if (!ch.uploads?.length) {
                chapters.push(ch);
                continue;
            }
            const files = [...(ch.library_materials ?? [])];
            for (const file of ch.uploads) files.push(await upload(file));
            chapters.push({ ...ch, library_materials: files, uploads: [] });
        }
        return { ...value, materials, chapters, uploads: [] };
    }
    return { resolve, stored: () => stored };
}
