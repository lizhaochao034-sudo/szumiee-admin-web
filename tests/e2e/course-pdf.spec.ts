// 验证课程 PDF 的分步上传、手动绑定、保存与未确认回执恢复。
import { openCourseResources } from './courseResources';
import { expect, test, type Page } from './isolatedTest';

const files = '**/api/auth/library/files';
const course = '**/api/auth/learning/courses/course-1';
const pdf = Buffer.from('%PDF-1.4\n%%EOF\n');
const filename = '课程 讲义+一.PDF';
const mimeType = 'application/pdf';
const MAX_BYTES = 10 * 1024 * 1024;
const detail = {
    file_id: 'fedc0000-0000-4000-8000-000000000123',
    folder_id: null,
    title: filename,
    description: null,
    category: null,
    filename,
    purpose: 'general',
    version: 1,
    content_version: 1,
    media_type: 'application/octet-stream',
    size_bytes: pdf.length,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    references: [],
    course_usages: [],
};

async function openUpload(page: Page) {
    const errors: string[] = [];
    const writes: string[] = [];

    page.on('pageerror', (error) => errors.push(error.message));
    page.on('request', (request) => {
        if (request.method() !== 'GET') writes.push(request.method() + ' ' + new URL(request.url()).pathname);
    });
    const draft = await openCourseResources(page);
    await page.getByRole('button', { name: '添加资料' }).click();
    const area = page.getByRole('dialog', { name: '添加资料' });
    const choose = area.getByLabel('选择资料文件');
    const add = area.getByRole('button', { name: '添加资料' });
    const upload = page.getByRole('button', { name: '保存课程', exact: true });
    await expect(add).toBeDisabled();
    async function stage(name = filename, buffer = pdf) {
        await choose.setInputFiles({ name, mimeType, buffer });
        await add.click();
        await expect(area).toBeHidden();
        expect(writes).toEqual([]);
    }
    return { draft, area, choose, add, upload, stage, writes, errors };
}

const uploadRequest = 'POST /api/auth/library/files';
const invalid = [
    '中断',
    '服务异常',
    '无详情',
    '错误用途',
    '正文版本非首版',
    '元数据版本非首版',
    '错误大小',
    '非约定成功码',
];

for (const scenario of invalid) {
    test('课程 PDF 上传未确认时保留草稿，禁止直接重发和绑定 · ' + scenario, async ({ page }) => {
        await page.route(files, (route) => {
            if (scenario === '中断') return route.abort('connectionreset');
            if (scenario === '服务异常') return route.fulfill({ status: 503, json: { detail: '暂不可用' } });
            if (scenario === '无详情') return route.fulfill({ status: 201, json: {} });
            const json = { ...detail };

            if (scenario === '错误用途') json['purpose'] = 'template';
            if (scenario === '正文版本非首版') json['content_version'] = 2;
            if (scenario === '元数据版本非首版') json['version'] = 2;
            if (scenario === '错误大小') json['size_bytes']++;
            return route.fulfill({ status: scenario === '非约定成功码' ? 200 : 201, json });
        });
        const { stage, upload, writes, errors } = await openUpload(page);
        await stage();
        await upload.evaluate((element: HTMLButtonElement) => {
            element.click();
            element.click();
        });
        const warning = page.getByRole('alert').filter({ hasText: '上传结果未确认' });
        await expect(warning).toBeVisible();
        await expect(page.getByLabel('课程名称', { exact: true })).toHaveValue('未保存课程名');
        await expect(page.getByText(filename, { exact: true })).toBeVisible();
        await upload.click();
        await expect(warning).toBeVisible();
        await expect(upload).toBeEnabled();
        expect({ writes, errors }).toEqual({ writes: [uploadRequest], errors: [] });
    });
}

test('课程 PDF 明确拒绝可重试，确认上传和绑定后仅手动保存写入草稿', async ({ page }) => {
    const { draft, stage, upload, writes, errors } = await openUpload(page);
    const attachment = {
        name: filename,
        oss_key: null,
        url: null,
        library_file_id: detail['file_id'],
        library_content_version: 1,
    };
    const saved = { ...draft, name: '未保存课程名', materials: [attachment], draft_revision: 'b'.repeat(64) };
    let uploads = 0;

    await page.route(files, (route) => {
        const body = route.request().postDataBuffer()!;

        expect(body.includes(pdf)).toBe(true);
        expect(body.includes(Buffer.from('filename="' + filename + '"'))).toBe(true);
        expect(body.toString()).toContain('name="title"\r\n\r\n' + filename);
        expect(body.toString()).toContain('name="purpose"\r\n\r\ngeneral');
        expect(body.toString()).not.toMatch(/name="(folder_id|replace_file_id|expected_version|course_id)"/);
        if (++uploads === 1) return route.fulfill({ status: 422, json: { detail: '文件无效' } });
        return route.fulfill({ status: 201, json: detail });
    });
    await page.route(course + '/draft', (route) => {
        expect(route.request().postDataJSON()).toMatchObject({
            expected_revision: draft['draft_revision'],
            materials: [attachment],
            name: saved['name'],
        });

        return route.fulfill({ json: saved });
    });
    await page.route(course + '/versions', (route) =>
        route.fulfill({
            status: 201,
            json: {
                course_id: draft.course_id,
                version_number: 2,
                version_id: '00000000-0000-4000-8000-000000000002',
                draft_revision: saved.draft_revision,
                status: 'published',
            },
        }),
    );
    await stage();
    await upload.click();
    await expect(page.locator('.ce-feedback')).toContainText(/422|文件无效/);
    await expect(upload).toBeEnabled();
    expect(writes).toEqual([uploadRequest]);
    await upload.evaluate((button: HTMLButtonElement) => {
        button.click();
        button.click();
    });
    await expect(page.getByRole('heading', { name: '课程详情', level: 1 })).toBeVisible();
    await expect(page.getByText(filename, { exact: true })).toBeVisible();
    expect(writes).toEqual([
        uploadRequest,
        uploadRequest,
        'PUT /api/auth/learning/courses/course-1/draft',
        'POST /api/auth/learning/courses/course-1/versions',
    ]);
    await page.getByRole('button', { name: '编辑课程', exact: true }).click();
    await page.getByRole('button', { name: '移除', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: '移除' }).click();
    await expect(page.getByText(filename, { exact: true })).toHaveCount(0);
    expect(writes).toHaveLength(4);
    expect(errors).toEqual([]);
});

test('课程 PDF 拒绝空文件、伪格式、超限和无效文件名，未上传时不写入', async ({ page }) => {
    const { area, choose, add, writes, errors } = await openUpload(page);
    const oversized = Buffer.alloc(MAX_BYTES + 1);

    pdf.copy(oversized);
    await page.route(files, (route) => route.fulfill({ status: 422, json: { detail: '服务端拒绝' } }));
    for (const { name, buffer, error } of [
        { name: '空.pdf', buffer: Buffer.alloc(0), error: /格式不支持|不是有效的 PDF/ },
        { name: '伪.pdf', buffer: Buffer.from('broken'), error: /格式不支持|不是有效的 PDF/ },
        { name: '讲义.txt', buffer: pdf, error: /格式不支持|不是有效的 PDF/ },
        { name: '超限.pdf', buffer: oversized, error: '10 MB' },
        { name: '讲'.repeat(252) + '.pdf', buffer: pdf, error: '文件名' },
        { name: '隐\u200b形.pdf', buffer: pdf, error: '文件名' },
    ]) {
        await choose.setInputFiles({ name, mimeType, buffer });
        await expect(area.getByRole('alert')).toContainText(error);
        await expect(add).toBeDisabled();
        expect(writes).toEqual([]);
    }

    await choose.setInputFiles([]);
    await expect(add).toBeDisabled();
    expect(errors).toEqual([]);
});

test('课程 PDF 接受恰好 10 MiB 与 255 字符文件名，标题按 120 个字符截取', async ({ page }) => {
    const { stage, upload, writes, errors, draft } = await openUpload(page);
    const name = '讲'.repeat(119) + '𠮷' + '义'.repeat(131) + '.pdf';
    const title = '讲'.repeat(119) + '𠮷';
    const buffer = Buffer.alloc(MAX_BYTES);

    pdf.copy(buffer);
    await page.route(files, (route) => {
        const body = route.request().postDataBuffer()!;

        expect(body.length).toBeLessThanOrEqual(MAX_BYTES + 32 * 1024);
        expect(body.includes(buffer)).toBe(true);
        expect(body.includes(Buffer.from('name="title"\r\n\r\n' + title + '\r\n'))).toBe(true);
        return route.fulfill({ status: 201, json: { ...detail, title, filename: name, size_bytes: MAX_BYTES } });
    });
    await page.route(course + '/draft', async (route) => {
        const content = route.request().postDataJSON();
        expect(content.materials[0]).toMatchObject({
            name: title,
            library_file_id: detail.file_id,
            library_content_version: 1,
        });
        await route.fulfill({ json: { ...draft, ...content, draft_revision: 'c'.repeat(64) } });
    });
    await page.route(course + '/versions', (route) =>
        route.fulfill({
            status: 201,
            json: {
                course_id: draft.course_id,
                version_number: 2,
                version_id: '00000000-0000-4000-8000-000000000002',
                draft_revision: 'c'.repeat(64),
                status: 'published',
            },
        }),
    );
    await stage(name, buffer);
    await upload.click();
    await expect(page.getByRole('heading', { name: '课程详情', level: 1 })).toBeVisible();
    expect(writes).toEqual([
        uploadRequest,
        'PUT /api/auth/learning/courses/course-1/draft',
        'POST /api/auth/learning/courses/course-1/versions',
    ]);
    expect(errors).toEqual([]);
});
